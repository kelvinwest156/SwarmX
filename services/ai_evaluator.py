"""
AI Tweet Evaluation Service for X-VibeBot.
Evaluates incoming tweets in batches (1 API call for up to 8 tweets) using DeepSeek
with prefix-cached prompts and exact token telemetry, plus on-demand 3-angle variant generation
and Gemini fallback.
"""

import json
import asyncio
import logging
from typing import Optional, Dict, Any, List, Set, Tuple

from services.ai_client import (
    get_best_available_model,
    get_cached_working_gemini_model,
    set_cached_working_gemini_model,
    sanitize_model_for_provider,
    get_gemini_client,
    get_deepseek_client,
    format_ai_error,
    log_deepseek_usage,
    log_gemini_usage,
    run_governed_ai_call,
    is_ai_rate_limit_error,
    get_healthy_gemini_models,
    _fetch_image_bytes,
    _sanitize_ai_tells,
    _clean_json_markdown,
    _scrub,
)
from services.ai_prompts import (
    build_system_prompt,
    build_single_evaluation_user_prompt,
    build_batch_evaluation_prompt,
    build_variants_prompt,
)

logger = logging.getLogger("x_vibebot.services.ai_evaluator")

# Track the last working Gemini model across evaluations
_last_working_gemini_model: Optional[str] = None

_MAX_TWEET_CHARS = 280


def _enforce_tweet_limit(text: str, max_len: int = _MAX_TWEET_CHARS) -> str:
    """Safely trims generated replies to X's 280-character ceiling without mid-word breaks."""
    clean = (text or "").strip()
    if len(clean) <= max_len:
        return clean
    cut = clean[:max_len]
    if " " in cut:
        word_cut = cut.rsplit(" ", 1)[0].rstrip(" ,.;:-")
        if len(word_cut) >= max_len // 2:
            return word_cut
    return cut.rstrip()


def _normalize_eval_dict(
    data: Any,
    raw_output: str = "",
    include_variants: bool = False,
) -> Dict[str, Any]:
    """Normalizes a single evaluation JSON object into the standard response shape."""
    if not isinstance(data, dict):
        return {
            "should_reply": False,
            "reply_text": None,
            "variants": {},
            "variants_json": None,
            "should_like": False,
            "urgency_score": 1,
            "reasoning": "Invalid AI evaluation format",
            "raw_response": raw_output,
        }

    action = str(data.get("action", "")).strip().lower()
    raw_variants = data.get("variants") if isinstance(data.get("variants"), dict) else {}

    variants: Dict[str, str] = {}
    for k, v in list(raw_variants.items())[:4]:
        clean_key = str(k).strip()[:64]
        clean_val = _enforce_tweet_limit(_sanitize_ai_tells(str(v or "")))
        if clean_key and clean_val:
            variants[clean_key] = clean_val

    first_variant = next(iter(variants.values()), "")
    primary = _enforce_tweet_limit(_sanitize_ai_tells(str(data.get("text", "") or ""))) or first_variant
    reasoning = str(data.get("reasoning", "")).strip()[:160]
    should_like = bool(data.get("should_like", False))
    try:
        urgency_score = max(1, min(10, int(data.get("urgency_score", 5))))
    except Exception:
        urgency_score = 5

    if include_variants and primary and not variants:
        variants["Primary Angle"] = primary

    if action == "reply" and primary:
        return {
            "should_reply": True,
            "reply_text": primary,
            "variants": variants,
            "variants_json": json.dumps(variants, ensure_ascii=False) if variants else None,
            "should_like": should_like,
            "urgency_score": urgency_score,
            "reasoning": reasoning or "Relevant post",
            "raw_response": raw_output,
        }
    return {
        "should_reply": False,
        "reply_text": None,
        "variants": {},
        "variants_json": None,
        "should_like": False,
        "urgency_score": 1,
        "reasoning": reasoning or "Skipped by AI filter",
        "raw_response": raw_output,
    }


def _parse_ai_json_payload(raw_output: str, include_variants: bool = False) -> Dict[str, Any]:
    """Parses the JSON response and preserves optional reply angles, should_like, and urgency_score."""
    cleaned = _clean_json_markdown(raw_output)
    data = json.loads(cleaned)
    if isinstance(data, list) and data and isinstance(data[0], dict):
        data = data[0]
    if not isinstance(data, dict):
        raise ValueError("AI evaluation response is not a JSON object")
    return _normalize_eval_dict(data, raw_output=raw_output, include_variants=include_variants)


async def _evaluate_with_gemini(
    tweet_text: str,
    tweet_author: Optional[str] = None,
    model_name: str = "gemini-2.0-flash",
    custom_key: Optional[str] = None,
    search_query: Optional[str] = None,
    persona_prompt: Optional[str] = None,
    extra_context: Optional[str] = None,
    temperature: float = 0.75,
    media_url: Optional[str] = None,
    learning_memory: Optional[Dict[str, Any]] = None,
    include_variants: bool = False,
    tenant_id: str = "default",
    task_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Generates evaluation, optional reply angles, like decision, and urgency score using Google Gemini + Vision."""
    client = get_gemini_client(custom_key=custom_key, tenant_id=tenant_id)
    if not client:
        logger.warning("GEMINI_API_KEY not configured. Skipping AI evaluation.")
        return {
            "should_reply": False,
            "reply_text": None,
            "variants": {},
            "variants_json": None,
            "should_like": False,
            "urgency_score": 1,
            "reasoning": "Google Gemini API key is not configured",
            "raw_response": "NO_API_KEY",
        }

    chosen_model = sanitize_model_for_provider("gemini", model_name)
    clean_model = chosen_model.replace("models/", "")
    user_content_text = build_single_evaluation_user_prompt(
        tweet_text=tweet_text,
        tweet_author=tweet_author,
        extra_context=extra_context,
        has_media=bool(media_url),
        learning_memory=learning_memory,
    )

    try:
        from google.genai import types

        contents_payload: Any = user_content_text
        has_vision = False
        if media_url:
            img_fetched = await _fetch_image_bytes(media_url)
            if img_fetched:
                img_bytes, mime_type = img_fetched
                has_vision = True
                contents_payload = [
                    user_content_text + "\n[An image is attached to this tweet. Inspect the visual details to make your reply hyper-relevant.]",
                    types.Part.from_bytes(data=img_bytes, mime_type=mime_type),
                ]

        config = types.GenerateContentConfig(
            system_instruction=build_system_prompt(
                search_query,
                persona_prompt,
                include_variants=include_variants,
            ),
            response_mime_type="application/json",
            temperature=temperature,
            max_output_tokens=1000 if include_variants else 350,
        )

        models_to_try = get_healthy_gemini_models(
            clean_model, custom_key=custom_key, tenant_id=tenant_id, limit=2
        )

        response = None
        last_err = None
        for candidate_model in models_to_try:
            try:
                response = await run_governed_ai_call(
                    "gemini",
                    lambda m=candidate_model: client.aio.models.generate_content(
                        model=m,
                        contents=contents_payload,
                        config=config,
                    ),
                    custom_key=custom_key,
                    tenant_id=tenant_id,
                    model_name=candidate_model,
                    timeout=12.0,
                )
                clean_model = candidate_model
                set_cached_working_gemini_model(tenant_id, candidate_model)
                break
            except Exception as try_err:
                last_err = try_err
                err_str = str(try_err)
                if any(tok in err_str for tok in ("401", "403", "API_KEY_INVALID", "PERMISSION_DENIED")):
                    break
                if is_ai_rate_limit_error(try_err):
                    logger.info(f"Gemini model {candidate_model} rate-limited; trying alternate healthy Gemini model...")
                    continue
                if any(code in err_str for code in ("404", "NOT_FOUND", "503", "UNAVAILABLE")) or isinstance(try_err, asyncio.TimeoutError):
                    logger.info(f"Model {candidate_model} unavailable ({_scrub(err_str)[:65]}); trying next model...")
                    continue
                raise try_err

        if response is None and last_err is not None:
            raise last_err

        await asyncio.to_thread(
            log_gemini_usage,
            response,
            tenant_id=tenant_id,
            task_type=task_type or "evaluate_single",
            model_name=clean_model,
        )
        raw_output = response.text or "" if response else ""
        logger.info(f"Gemini ({clean_model}) evaluated @{str(tweet_author or 'unknown')[:64]} (vision={has_vision})")
        return _parse_ai_json_payload(raw_output, include_variants=include_variants)

    except Exception as e:
        err_msg = _scrub(str(e))
        logger.error(f"Error calling Google Gemini API ({clean_model}): {err_msg}")
        clean_err = format_ai_error(e, provider="gemini")
        return {
            "should_reply": False,
            "reply_text": None,
            "variants": {},
            "variants_json": None,
            "should_like": False,
            "urgency_score": 1,
            "reasoning": clean_err,
            "raw_response": f"ERROR: {err_msg}",
        }


async def _evaluate_with_deepseek(
    tweet_text: str,
    tweet_author: Optional[str] = None,
    model_name: str = "deepseek-chat",
    custom_key: Optional[str] = None,
    search_query: Optional[str] = None,
    persona_prompt: Optional[str] = None,
    extra_context: Optional[str] = None,
    temperature: float = 0.75,
    media_url: Optional[str] = None,
    learning_memory: Optional[Dict[str, Any]] = None,
    include_variants: bool = False,
    tenant_id: str = "default",
    task_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Single-tweet evaluation with DeepSeek API, prefix-cached prompt, and token telemetry."""
    client = get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id)
    if not client:
        return {
            "should_reply": False,
            "reply_text": None,
            "variants": {},
            "variants_json": None,
            "should_like": False,
            "urgency_score": 1,
            "reasoning": "DeepSeek API key not configured",
            "raw_response": "NO_API_KEY",
        }

    chosen_model = sanitize_model_for_provider("deepseek", model_name)
    user_content = build_single_evaluation_user_prompt(
        tweet_text=tweet_text,
        tweet_author=tweet_author,
        extra_context=extra_context,
        has_media=bool(media_url),
        learning_memory=learning_memory,
    )

    try:
        kwargs: Dict[str, Any] = {
            "model": chosen_model,
            "messages": [
                {
                    "role": "system",
                    "content": build_system_prompt(
                        search_query,
                        persona_prompt,
                        include_variants=include_variants,
                    ),
                },
                {"role": "user", "content": user_content},
            ],
            "max_tokens": (800 if "reasoner" in chosen_model.lower() else (900 if include_variants else 260)),
        }
        if "reasoner" not in chosen_model.lower():
            kwargs["response_format"] = {"type": "json_object"}
            kwargs["temperature"] = temperature

        response = await run_governed_ai_call(
            "deepseek",
            lambda: client.chat.completions.create(**kwargs),
            custom_key=custom_key,
            tenant_id=tenant_id,
            timeout=18.0,
        )
        await asyncio.to_thread(
            log_deepseek_usage,
            response,
            tenant_id=tenant_id,
            task_type=task_type or "evaluate_single",
            model_name=chosen_model,
        )
        choices = getattr(response, "choices", None) or []
        if not choices or not getattr(choices[0], "message", None):
            raise RuntimeError("DeepSeek returned an empty response")
        raw_output = choices[0].message.content or ""
        logger.info(f"DeepSeek ({chosen_model}) evaluated @{str(tweet_author or 'unknown')[:64]}")
        return _parse_ai_json_payload(raw_output, include_variants=include_variants)
    except Exception as e:
        err_msg = _scrub(str(e))
        logger.error(f"Error calling DeepSeek API ({chosen_model}): {err_msg}")
        clean_err = format_ai_error(e, provider="deepseek")
        return {
            "should_reply": False,
            "reply_text": None,
            "variants": {},
            "variants_json": None,
            "should_like": False,
            "urgency_score": 1,
            "reasoning": clean_err,
            "raw_response": f"ERROR: {err_msg}",
        }


async def evaluate_tweet(
    tweet_text: str,
    tweet_author: Optional[str] = None,
    model_name: Optional[str] = None,
    custom_key: Optional[str] = None,
    search_query: Optional[str] = None,
    persona_prompt: Optional[str] = None,
    extra_context: Optional[str] = None,
    temperature: float = 0.75,
    media_url: Optional[str] = None,
    learning_memory: Optional[Dict[str, Any]] = None,
    include_variants: bool = False,
    tenant_id: str = "default",
    tried_providers: Optional[Set[str]] = None,
    task_type: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Evaluates a single scraped tweet using the best available AI provider with one-way failover
    (preventing DeepSeek<->Gemini ping-pong loops).
    """
    tried: Set[str] = set(tried_providers) if tried_providers else set()
    primary_provider, resolved_model = get_best_available_model(
        task_type="evaluate",
        custom_key=custom_key,
        tenant_id=tenant_id,
    )

    provider_order = [primary_provider, "gemini" if primary_provider == "deepseek" else "deepseek"]
    last_res: Optional[Dict[str, Any]] = None

    for idx, prov in enumerate(provider_order):
        if prov in tried:
            continue

        if idx == 0 and model_name and model_name != "auto":
            cand_model = sanitize_model_for_provider(prov, model_name)
        else:
            cand_model = resolved_model if idx == 0 else sanitize_model_for_provider(prov)

        if prov == "gemini":
            if idx > 0 and not get_gemini_client(custom_key=custom_key, tenant_id=tenant_id):
                continue
            tried.add("gemini")
            res = await _evaluate_with_gemini(
                tweet_text=tweet_text,
                tweet_author=tweet_author,
                model_name=cand_model,
                custom_key=custom_key,
                search_query=search_query,
                persona_prompt=persona_prompt,
                extra_context=extra_context,
                temperature=temperature,
                media_url=media_url,
                learning_memory=learning_memory,
                include_variants=include_variants,
                tenant_id=tenant_id,
                task_type=task_type,
            )
        else:
            if idx > 0 and not get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id):
                continue
            tried.add("deepseek")
            res = await _evaluate_with_deepseek(
                tweet_text=tweet_text,
                tweet_author=tweet_author,
                model_name=cand_model,
                custom_key=custom_key,
                search_query=search_query,
                persona_prompt=persona_prompt,
                extra_context=extra_context,
                temperature=temperature,
                media_url=media_url,
                learning_memory=learning_memory,
                include_variants=include_variants,
                tenant_id=tenant_id,
                task_type=task_type,
            )

        last_res = res
        raw_resp = res.get("raw_response", "")
        succeeded = bool(res.get("reply_text")) or (
            res.get("should_reply") is False
            and raw_resp != "NO_API_KEY"
            and not str(raw_resp).startswith("ERROR:")
        )
        if succeeded:
            return res

        logger.info(f"{prov.capitalize()} single evaluation did not complete; checking next provider if available...")

    return last_res or {
        "should_reply": False,
        "reply_text": None,
        "variants": {},
        "variants_json": None,
        "should_like": False,
        "urgency_score": 1,
        "reasoning": "No AI API key configured",
        "raw_response": "NO_API_KEY",
    }


def _extract_batch_matches(
    raw_output: str,
    chunk_ids: Set[str],
    include_variants: bool,
) -> Tuple[Dict[str, Dict[str, Any]], int]:
    """Parses JSON batch response from DeepSeek or Gemini and matches IDs back to tweets."""
    cleaned = _clean_json_markdown(raw_output)
    parsed = json.loads(cleaned)

    if isinstance(parsed, dict):
        items_list = parsed.get("results") or parsed.get("items") or parsed.get("evaluations")
    elif isinstance(parsed, list):
        items_list = parsed
    else:
        items_list = None

    matched: Dict[str, Dict[str, Any]] = {}
    if isinstance(items_list, list):
        for entry in items_list:
            if not isinstance(entry, dict):
                continue
            eid = str(entry.get("id") or entry.get("tweet_id") or "").strip()
            if eid and eid in chunk_ids:
                matched[eid] = _normalize_eval_dict(
                    entry,
                    raw_output=raw_output,
                    include_variants=include_variants,
                )
    return matched, len(matched)


async def _run_deepseek_batch_chunk(
    chunk: List[Dict[str, Any]],
    chunk_ids: Set[str],
    sys_prompt: str,
    usr_prompt: str,
    model_name: Optional[str],
    custom_key: Optional[str],
    temperature: float,
    include_variants: bool,
    tenant_id: str,
    task_type: Optional[str],
) -> Tuple[Dict[str, Dict[str, Any]], bool]:
    """Executes one batch evaluation chunk on DeepSeek."""
    client = get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id)
    if not client:
        return {}, False

    chosen_model = sanitize_model_for_provider("deepseek", None if model_name == "auto" else model_name)
    is_reasoner = "reasoner" in chosen_model.lower()
    max_tok = (len(chunk) * 320 + 200) if include_variants else (len(chunk) * 140 + 150)
    if is_reasoner:
        max_tok = max(800, max_tok)

    kwargs: Dict[str, Any] = {
        "model": chosen_model,
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": usr_prompt},
        ],
        "max_tokens": min(4000, max(800 if is_reasoner else 400, max_tok)),
    }
    if not is_reasoner:
        kwargs["response_format"] = {"type": "json_object"}
        kwargs["temperature"] = temperature

    response = await run_governed_ai_call(
        "deepseek",
        lambda: client.chat.completions.create(**kwargs),
        custom_key=custom_key,
        tenant_id=tenant_id,
        timeout=25.0,
    )
    await asyncio.to_thread(
        log_deepseek_usage,
        response,
        tenant_id=tenant_id,
        task_type=task_type or "evaluate_batch",
        model_name=chosen_model,
    )
    choices = getattr(response, "choices", None) or []
    if not choices or not getattr(choices[0], "message", None):
        raise RuntimeError("DeepSeek returned empty choices for batch evaluation")

    raw_output = choices[0].message.content or ""
    matched, matched_count = _extract_batch_matches(raw_output, chunk_ids, include_variants)
    if matched_count > 0:
        logger.info(
            f"DeepSeek ({chosen_model}) batch-evaluated {len(chunk)} tweets in 1 API call "
            f"(matched {matched_count}/{len(chunk)})."
        )
        return matched, True
    logger.warning(f"DeepSeek ({chosen_model}) batch response matched 0/{len(chunk)} tweet IDs.")
    return {}, False


async def _run_gemini_batch_chunk(
    chunk: List[Dict[str, Any]],
    chunk_ids: Set[str],
    sys_prompt: str,
    usr_prompt: str,
    model_name: Optional[str],
    custom_key: Optional[str],
    temperature: float,
    include_variants: bool,
    tenant_id: str,
    task_type: Optional[str],
) -> Tuple[Dict[str, Dict[str, Any]], bool]:
    """Executes one batch evaluation chunk on Google Gemini in a single governed JSON call."""
    client = get_gemini_client(custom_key=custom_key, tenant_id=tenant_id)
    if not client:
        return {}, False

    from google.genai import types
    chosen_model = sanitize_model_for_provider(
        "gemini",
        model_name if (model_name and model_name != "auto") else get_cached_working_gemini_model(tenant_id),
    )
    max_tok = min(4096, (len(chunk) * 320 + 250) if include_variants else (len(chunk) * 160 + 200))
    cfg = types.GenerateContentConfig(
        system_instruction=sys_prompt,
        response_mime_type="application/json",
        temperature=temperature,
        max_output_tokens=max_tok,
    )

    fallback_candidates = get_healthy_gemini_models(
        chosen_model, custom_key=custom_key, tenant_id=tenant_id, limit=2
    )

    response = None
    used_model = chosen_model
    last_err: Optional[BaseException] = None
    for candidate_model in fallback_candidates:
        try:
            response = await run_governed_ai_call(
                "gemini",
                lambda m=candidate_model: client.aio.models.generate_content(
                    model=m,
                    contents=usr_prompt,
                    config=cfg,
                ),
                custom_key=custom_key,
                tenant_id=tenant_id,
                model_name=candidate_model,
                timeout=22.0,
            )
            used_model = candidate_model
            set_cached_working_gemini_model(tenant_id, candidate_model)
            break
        except Exception as try_err:
            last_err = try_err
            err_str = str(try_err)
            if any(tok in err_str for tok in ("401", "403", "API_KEY_INVALID", "PERMISSION_DENIED")):
                break
            if is_ai_rate_limit_error(try_err):
                logger.info(f"Gemini batch model {candidate_model} rate-limited; trying alternate healthy Gemini model...")
                continue
            if any(code in err_str for code in ("404", "NOT_FOUND", "503", "UNAVAILABLE")) or isinstance(try_err, asyncio.TimeoutError):
                logger.info(f"Gemini batch model {candidate_model} unavailable; trying next model...")
                continue
            raise try_err

    if response is None:
        if last_err is not None:
            raise last_err
        return {}, False

    await asyncio.to_thread(
        log_gemini_usage,
        response,
        tenant_id=tenant_id,
        task_type=task_type or "evaluate_batch",
        model_name=used_model,
    )
    raw_output = response.text or ""
    matched, matched_count = _extract_batch_matches(raw_output, chunk_ids, include_variants)
    if matched_count > 0:
        logger.info(
            f"Gemini ({used_model}) batch-evaluated {len(chunk)} tweets in 1 API call "
            f"(matched {matched_count}/{len(chunk)})."
        )
        return matched, True
    logger.warning(f"Gemini ({used_model}) batch response matched 0/{len(chunk)} tweet IDs.")
    return {}, False


async def evaluate_tweets_batch(
    tweets: List[Dict[str, Any]],
    model_name: Optional[str] = None,
    custom_key: Optional[str] = None,
    search_query: Optional[str] = None,
    persona_prompt: Optional[str] = None,
    temperature: float = 0.75,
    learning_memory: Optional[Dict[str, Any]] = None,
    include_variants: bool = False,
    tenant_id: str = "default",
    task_type: Optional[str] = None,
) -> Dict[str, Dict[str, Any]]:
    """
    Evaluates a batch of candidate tweets (up to 8 per request) in ONE single API call
    across both Gemini and DeepSeek, with batch-level provider failover before any single-tweet fallback.
    """
    if not tweets:
        return {}

    results_by_id: Dict[str, Dict[str, Any]] = {}
    primary_provider, _ = get_best_available_model(
        task_type="evaluate",
        custom_key=custom_key,
        tenant_id=tenant_id,
    )
    provider_order = [primary_provider, "gemini" if primary_provider == "deepseek" else "deepseek"]

    chunk_size = 8
    for start_idx in range(0, len(tweets), chunk_size):
        chunk = tweets[start_idx : start_idx + chunk_size]
        sys_prompt, usr_prompt = build_batch_evaluation_prompt(
            tweets=chunk,
            search_query=search_query,
            persona_prompt=persona_prompt,
            learning_memory=learning_memory,
            include_variants=include_variants,
        )

        chunk_ids = {
            str(t.get("tweet_id") or t.get("id") or "").strip()
            for t in chunk
            if str(t.get("tweet_id") or t.get("id") or "").strip()
        }
        batch_parsed_ok = False
        batch_tried_providers: Set[str] = set()

        for prov in provider_order:
            if prov == "deepseek" and not get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id):
                continue
            if prov == "gemini" and not get_gemini_client(custom_key=custom_key, tenant_id=tenant_id):
                continue

            batch_tried_providers.add(prov)
            try:
                if prov == "deepseek":
                    matched, ok = await _run_deepseek_batch_chunk(
                        chunk=chunk,
                        chunk_ids=chunk_ids,
                        sys_prompt=sys_prompt,
                        usr_prompt=usr_prompt,
                        model_name=model_name,
                        custom_key=custom_key,
                        temperature=temperature,
                        include_variants=include_variants,
                        tenant_id=tenant_id,
                        task_type=task_type,
                    )
                else:
                    matched, ok = await _run_gemini_batch_chunk(
                        chunk=chunk,
                        chunk_ids=chunk_ids,
                        sys_prompt=sys_prompt,
                        usr_prompt=usr_prompt,
                        model_name=model_name,
                        custom_key=custom_key,
                        temperature=temperature,
                        include_variants=include_variants,
                        tenant_id=tenant_id,
                        task_type=task_type,
                    )

                if ok and matched:
                    results_by_id.update(matched)
                    batch_parsed_ok = True
                    break
            except Exception as e:
                logger.warning(
                    f"Batch evaluation error on {prov} ({model_name or 'auto'}): {_scrub(e)}"
                )

        # Fallback ONLY for tweets in this chunk not matched by batch calls
        if not batch_parsed_ok or any(tid not in results_by_id for tid in chunk_ids):
            for t in chunk:
                tid = str(t.get("tweet_id") or t.get("id") or "").strip()
                if not tid or tid in results_by_id:
                    continue
                res = await evaluate_tweet(
                    tweet_text=str(t.get("text") or t.get("tweet_text") or ""),
                    tweet_author=t.get("author") or t.get("tweet_author"),
                    model_name=model_name,
                    custom_key=custom_key,
                    search_query=search_query,
                    persona_prompt=persona_prompt,
                    extra_context=t.get("extra_context"),
                    temperature=temperature,
                    media_url=t.get("media_url"),
                    learning_memory=learning_memory,
                    include_variants=include_variants,
                    tenant_id=tenant_id,
                    tried_providers=batch_tried_providers if not batch_parsed_ok else None,
                    task_type=task_type,
                )
                results_by_id[tid] = res
                if res.get("raw_response") == "NO_API_KEY":
                    break

    return results_by_id


async def generate_reply_variants(
    tweet_text: str,
    tweet_author: Optional[str] = None,
    current_reply: str = "",
    persona_prompt: Optional[str] = None,
    model_name: Optional[str] = None,
    custom_key: Optional[str] = None,
    tenant_id: str = "default",
    task_type: Optional[str] = None,
) -> Dict[str, Any]:
    """
    On-demand generation of 3 distinct reply angle variants for a single queued draft.
    Called only when the user clicks "Generate 3 angles" in the Review Queue.
    """
    sys_prompt, usr_prompt = build_variants_prompt(
        tweet_text=tweet_text or "",
        tweet_author=tweet_author or "creator",
        current_reply=current_reply or "",
        persona_prompt=persona_prompt,
    )

    def _extract_variants(raw_str: str) -> Dict[str, str]:
        cleaned = _clean_json_markdown(raw_str)
        data = json.loads(cleaned)
        if not isinstance(data, dict):
            return {}
        raw_vars = data.get("variants") if isinstance(data.get("variants"), dict) else data
        out: Dict[str, str] = {}
        if isinstance(raw_vars, dict):
            for k, v in list(raw_vars.items())[:3]:
                ck = str(k).strip()[:64]
                cv = _enforce_tweet_limit(_sanitize_ai_tells(str(v or "")))
                if ck and cv:
                    out[ck] = cv
        return out

    primary_provider, _ = get_best_available_model(
        task_type="variants",
        custom_key=custom_key,
        tenant_id=tenant_id,
    )
    provider_order = [primary_provider, "gemini" if primary_provider == "deepseek" else "deepseek"]
    tried_providers: Set[str] = set()
    last_error: Optional[str] = None
    had_any_client = False

    for prov in provider_order:
        if prov in tried_providers:
            continue
        tried_providers.add(prov)

        if prov == "deepseek":
            ds_client = get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id)
            if not ds_client:
                continue
            had_any_client = True
            chosen_model = sanitize_model_for_provider("deepseek", None if model_name == "auto" else model_name)
            try:
                is_reasoner = "reasoner" in chosen_model.lower()
                kwargs: Dict[str, Any] = {
                    "model": chosen_model,
                    "messages": [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": usr_prompt},
                    ],
                    "max_tokens": 800 if is_reasoner else 450,
                }
                if not is_reasoner:
                    kwargs["response_format"] = {"type": "json_object"}
                    kwargs["temperature"] = 0.85

                resp = await run_governed_ai_call(
                    "deepseek",
                    lambda: ds_client.chat.completions.create(**kwargs),
                    custom_key=custom_key,
                    tenant_id=tenant_id,
                    timeout=18.0,
                )
                await asyncio.to_thread(
                    log_deepseek_usage,
                    resp,
                    tenant_id=tenant_id,
                    task_type=task_type or "variants",
                    model_name=chosen_model,
                )
                choices = getattr(resp, "choices", None) or []
                if not choices or not getattr(choices[0], "message", None):
                    last_error = "DeepSeek returned an empty response."
                    continue
                raw_out = choices[0].message.content or ""
                variants = _extract_variants(raw_out)
                if variants:
                    return {
                        "success": True,
                        "variants": variants,
                        "variants_json": json.dumps(variants, ensure_ascii=False),
                    }
                last_error = "DeepSeek returned empty or invalid reply variants."
            except Exception as e:
                logger.error(f"DeepSeek generate_reply_variants error: {_scrub(e)}")
                last_error = format_ai_error(e, provider="deepseek")
        else:
            gem_client = get_gemini_client(custom_key=custom_key, tenant_id=tenant_id)
            if not gem_client:
                continue
            had_any_client = True
            gem_models = get_healthy_gemini_models(
                None if model_name == "auto" else model_name,
                custom_key=custom_key,
                tenant_id=tenant_id,
                limit=2,
            )
            for gem_model in gem_models:
                try:
                    from google.genai import types
                    resp = await run_governed_ai_call(
                        "gemini",
                        lambda m=gem_model: gem_client.aio.models.generate_content(
                            model=m,
                            contents=usr_prompt,
                            config=types.GenerateContentConfig(
                                system_instruction=sys_prompt,
                                response_mime_type="application/json",
                                temperature=0.85,
                                max_output_tokens=500,
                            ),
                        ),
                        custom_key=custom_key,
                        tenant_id=tenant_id,
                        model_name=gem_model,
                        timeout=12.0,
                    )
                    await asyncio.to_thread(
                        log_gemini_usage,
                        resp,
                        tenant_id=tenant_id,
                        task_type=task_type or "variants",
                        model_name=gem_model,
                    )
                    if resp and resp.text:
                        variants = _extract_variants(resp.text)
                        if variants:
                            return {
                                "success": True,
                                "variants": variants,
                                "variants_json": json.dumps(variants, ensure_ascii=False),
                            }
                    last_error = "Google Gemini returned empty or invalid reply variants."
                except Exception as e:
                    logger.error(f"Gemini generate_reply_variants ({gem_model}) error: {_scrub(e)}")
                    last_error = format_ai_error(e, provider="gemini")
                    if any(tok in str(e) for tok in ("401", "403", "API_KEY_INVALID", "PERMISSION_DENIED")):
                        break

    return {
        "success": False,
        "variants": {},
        "variants_json": None,
        "error": last_error or ("No AI API key configured." if not had_any_client else "Failed to generate reply variants."),
    }
