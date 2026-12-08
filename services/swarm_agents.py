"""
Per-Tenant Specialist Swarm Agents for X-VibeBot.

All 5 agents (`scout`, `postman`, `reply_guy`, `commentator`, `curator`) share each tenant's
isolated `XBrowserWorker` (serialized per worker and bounded globally by `state.get_browser_semaphore()`)
and run cleanly across all tenants with:
- Short thread-offloaded DB sessions (never held across `await` calls)
- Per-tenant cookie restoration and handle syncing
- Zero-token Python spam pre-filtering & batch SQL deduplication
- Single batched AI evaluation calls (`evaluate_tweets_batch`) for both Gemini and DeepSeek
- Per-agent token attribution (`task_type="agent:<name>"`) and per-agent daily budget enforcement
- Tenant guardrails (global pause, suspension, active subscription, active hours, action & queue caps)
"""

import asyncio
import json
import logging
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, Tuple

import ai_engine
import core.state as state
from core.security import has_valid_x_auth_cookie
from core.web_scout import scout_and_rank_topics
from database import (
    SessionLocal,
    compute_random_schedule_time,
    create_knowledge_entry,
    ensure_default_swarm_agents,
    get_agent_config,
    get_daily_actions_count,
    get_daily_original_posts_count,
    get_decrypted_api_key,
    get_decrypted_cookies_json,
    get_fresh_knowledge_for_postman,
    get_hourly_actions_count,
    get_learning_memory,
    get_pending_approval_count,
    get_platform_settings,
    get_processed_tweet_ids_batch,
    get_recent_reply_texts,
    is_tenant_subscription_active,
    is_text_too_similar_to_list,
    is_within_active_hours,
    list_knowledge_entries,
    mark_knowledge_used_by_postman,
    mark_swarm_agent_state,
    record_processed_tweet,
)
from models import AgentWorkerConfig

logger = logging.getLogger("x_vibebot.swarm_agents")

# Per-(tenant_id, agent_name) locks prevent overlapping runs of the same agent
_agent_run_locks: Dict[Tuple[str, str], asyncio.Lock] = {}


def _get_agent_lock(tenant_id: str, agent_name: str) -> asyncio.Lock:
    key = (tenant_id, agent_name)
    lock = _agent_run_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _agent_run_locks[key] = lock
    return lock


def _load_agent_settings(row: Optional[AgentWorkerConfig]) -> Dict[str, Any]:
    if not row or not row.settings_json:
        return {}
    try:
        data = json.loads(row.settings_json)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _restore_worker_cookies_sync(worker: Any, cookies_json_val: Optional[str], tenant_id: str) -> None:
    import os
    if (
        cookies_json_val
        and not os.path.isfile(worker.cookies_backup_path)
        and has_valid_x_auth_cookie(cookies_json_val)
    ):
        try:
            saved = json.loads(cookies_json_val)
            if isinstance(saved, list) and saved:
                os.makedirs(worker.profile_dir, exist_ok=True)
                with open(worker.cookies_backup_path, "w", encoding="utf-8") as f:
                    json.dump(saved, f, indent=2)
                try:
                    os.chmod(worker.cookies_backup_path, 0o600)
                except Exception:
                    pass
                logger.info(f"Tenant '{tenant_id}': Restored X session cookies for Swarm worker.")
        except Exception as exc:
            logger.debug(f"Swarm cookie restore notice for '{tenant_id}': {exc}")


async def _ensure_browser_logged_in(tenant_id: str) -> Tuple[Optional[Any], Optional[str]]:
    """
    Restores encrypted tenant cookies if needed, verifies X session status under the global
    browser semaphore, syncs @handle to AgentConfig, and returns (worker, linked_username).
    """
    def _load_cookie_ctx():
        db = SessionLocal()
        try:
            cfg = get_agent_config(db, tenant_id=tenant_id)
            return get_decrypted_cookies_json(cfg), cfg.linked_username
        finally:
            db.close()

    cookies_json_val, stored_username = await asyncio.to_thread(_load_cookie_ctx)
    worker = state.get_tenant_browser_worker(tenant_id)
    _restore_worker_cookies_sync(worker, cookies_json_val, tenant_id)

    try:
        async with state.get_browser_semaphore():
            logged_in = await asyncio.wait_for(worker.check_login_status(verify_live=False), timeout=20.0)
    except asyncio.TimeoutError:
        logger.warning(f"Swarm browser login check timed out for tenant '{tenant_id}'.")
        return None, stored_username
    except Exception as exc:
        logger.warning(f"Swarm browser login check error for tenant '{tenant_id}': {exc}")
        return None, stored_username

    state.tenant_login_states[tenant_id] = bool(logged_in)
    if tenant_id == "default":
        state.is_session_logged_in = bool(logged_in)

    if not logged_in:
        return None, stored_username

    def _sync_handle():
        db = SessionLocal()
        try:
            state.sync_detected_username(db, tenant_id=tenant_id, worker=worker)
            cfg = get_agent_config(db, tenant_id=tenant_id)
            return worker.logged_in_username or cfg.linked_username
        finally:
            db.close()

    resolved_handle = await asyncio.to_thread(_sync_handle)
    return worker, resolved_handle


def _load_tenant_agent_context(tenant_id: str) -> Dict[str, Any]:
    """Reads all needed tenant AgentConfig fields & queue counts in a single short DB session."""
    db = SessionLocal()
    try:
        cfg = get_agent_config(db, tenant_id=tenant_id)
        return {
            "search_query": (state.get_active_search_query(tenant_id) or cfg.search_query or "AI & Tech").strip(),
            "base_search_query": (cfg.search_query or "AI & Tech").strip(),
            "smart_query_enabled": bool(getattr(cfg, "smart_query_enabled", True)),
            "persona_prompt": cfg.persona_prompt or "Casual, sharp, dry humor, short sentences, no corporate buzzwords",
            "selected_model": cfg.selected_model or "auto",
            "custom_key": get_decrypted_api_key(cfg),
            "linked_username": (cfg.linked_username or "").strip(),
            "auto_pilot": bool(cfg.auto_pilot_mode),
            "max_pending_queue": int(getattr(cfg, "max_pending_queue", 8) or 8),
            "daily_original_post_cap": int(getattr(cfg, "daily_original_post_cap", 3) or 3),
            "daily_cap": cfg.effective_daily_cap(),
            "hourly_cap": cfg.effective_hourly_cap(),
            "pending_count": get_pending_approval_count(db, tenant_id=tenant_id),
            "orig_today": get_daily_original_posts_count(db, tenant_id=tenant_id),
            "daily_used": get_daily_actions_count(db, tenant_id=tenant_id),
            "hourly_used": get_hourly_actions_count(db, tenant_id=tenant_id),
            "learning_memory": get_learning_memory(db, limit_approved=4, limit_skipped=3, tenant_id=tenant_id),
            "recent_reply_texts": get_recent_reply_texts(db, tenant_id=tenant_id, limit=20),
        }
    finally:
        db.close()


async def run_scout_agent(tenant_id: str, settings: Dict[str, Any], manual: bool = False) -> str:
    """
    Scout: Scans live Google News / Web Radar for the tenant's niche and saves
    deduplicated structured research notes into the shared Knowledge Repo for Postman.
    """
    ctx = await asyncio.to_thread(_load_tenant_agent_context, tenant_id)
    niche = ctx["base_search_query"] or ctx["search_query"] or "AI & Tech"
    max_notes = max(1, min(6, int(settings.get("max_notes_per_run", 4))))

    topics = await scout_and_rank_topics(
        niche=niche,
        limit=max_notes,
        custom_key=ctx["custom_key"],
        tenant_id=tenant_id,
        task_type="agent:scout",
    )
    if not topics:
        return "No fresh web trends found for your niche keywords."

    def _save_notes() -> int:
        db = SessionLocal()
        try:
            existing_rows = list_knowledge_entries(db, tenant_id=tenant_id, limit=50, include_used=True)
            existing_topics: Set[str] = {
                (r.get("topic") or "").strip().lower()
                for r in existing_rows
                if r.get("topic")
            }
            saved = 0
            for item in topics[:max_notes]:
                title = (item.get("title") or "").strip()
                if not title or title[:155].lower() in existing_topics:
                    continue
                source = (item.get("source") or "Web Radar").strip()
                url = (item.get("url") or item.get("link") or "").strip() or None
                hook = (item.get("hook_summary") or "").strip()
                suggested_q = (item.get("suggested_query") or "").strip() or None
                try:
                    raw_rel = int(item.get("relevance_score", 8))
                except Exception:
                    raw_rel = 8
                relevance_score = max(50, min(100, raw_rel * 10 if raw_rel <= 10 else raw_rel))

                summary = hook if hook else f"{title} (via {source})"
                facts = [f"Headline: {title}", f"Source: {source}"]
                if item.get("pub_date"):
                    facts.append(f"Published: {item['pub_date']}")

                create_knowledge_entry(
                    db,
                    tenant_id=tenant_id,
                    topic=title[:155],
                    summary=summary,
                    key_facts=facts,
                    source_agent="scout",
                    source_url=url,
                    suggested_query=suggested_q or niche[:64],
                    relevance_score=relevance_score,
                    is_pinned=False,
                    ttl_hours=72,
                )
                existing_topics.add(title[:155].lower())
                saved += 1
            return saved
        finally:
            db.close()

    saved_count = await asyncio.to_thread(_save_notes)
    if saved_count:
        state.emit_tenant_event(tenant_id, "knowledge_updated", {"added": saved_count})
        return f"Saved {saved_count} fresh trend note(s) to Knowledge Repo."
    return "All discovered web trends were already in your Knowledge Repo."


async def run_postman_agent(tenant_id: str, settings: Dict[str, Any], manual: bool = False) -> str:
    """
    Postman: Reads fresh or pinned notes from the Knowledge Repo + user's voice
    and drafts an original post or thread into the Review Queue (or schedules in Autopilot).
    """
    ctx = await asyncio.to_thread(_load_tenant_agent_context, tenant_id)
    if not ctx["auto_pilot"] and ctx["pending_count"] >= ctx["max_pending_queue"]:
        return f"Skipped: Review queue is full ({ctx['pending_count']}/{ctx['max_pending_queue']} pending)."
    if not manual and ctx["orig_today"] >= ctx["daily_original_post_cap"]:
        return f"Skipped: Daily original post cap ({ctx['daily_original_post_cap']}) reached."

    def _load_knowledge_snapshot():
        db = SessionLocal()
        try:
            entries = get_fresh_knowledge_for_postman(db, tenant_id=tenant_id, limit=3)
            if not entries:
                return None
            primary = entries[0]
            try:
                facts = json.loads(primary.key_facts_json or "[]")
            except Exception:
                facts = []
            return {
                "id": primary.id,
                "topic": primary.topic,
                "summary": primary.summary,
                "source_agent": primary.source_agent or "scout",
                "source_url": primary.source_url,
                "facts": facts,
            }
        finally:
            db.close()

    primary = await asyncio.to_thread(_load_knowledge_snapshot)
    if not primary:
        return "No unused or pinned Knowledge Repo notes available. Run Scout or add a note."

    context_block = f"Topic: {primary['topic']}\nSummary: {primary['summary']}"
    if primary["facts"]:
        context_block += "\nKey Facts: " + " | ".join(str(f) for f in primary["facts"][:4])

    prefer_thread = bool(settings.get("prefer_thread", False))
    mode = "thread" if prefer_thread else "post"
    niche = ctx["base_search_query"] or ctx["search_query"]

    gen = await ai_engine.generate_original_content(
        mode=mode,
        search_query=f"{primary['topic']} ({niche})"[:180],
        persona_prompt=ctx["persona_prompt"],
        live_tweets=[
            {
                "author": primary["source_agent"],
                "text": context_block,
                "metrics": "Knowledge Repo Note",
            }
        ],
        model_name=ctx["selected_model"],
        custom_key=ctx["custom_key"],
        learning_memory=ctx["learning_memory"],
        include_variants=False,
        tenant_id=tenant_id,
        task_type="agent:postman",
    )

    draft_text = (gen.get("text") or "").strip() if isinstance(gen, dict) else ""
    if not gen or not gen.get("success") or not draft_text:
        err_detail = (gen or {}).get("error") or "AI returned an empty draft"
        return f"Postman could not generate draft: {err_detail}"

    chosen_mode = gen.get("action_type") or mode
    urgency = int(gen.get("urgency_score", 7) or 7)
    tweet_id = f"postman_{uuid.uuid4().hex[:12]}"
    author_label = (ctx["linked_username"] or "you").lstrip("@") or "you"

    def _save_post():
        db = SessionLocal()
        try:
            cfg = get_agent_config(db, tenant_id=tenant_id)
            target_status = "scheduled" if ctx["auto_pilot"] else "pending_approval"
            sched_utc = compute_random_schedule_time(db, cfg, urgency_score=urgency) if ctx["auto_pilot"] else None
            record_processed_tweet(
                db=db,
                tweet_id=tweet_id,
                tenant_id=tenant_id,
                action_type=chosen_mode,
                tweet_text=f"[Knowledge Repo] {primary['topic']}",
                tweet_author=author_label,
                tweet_url=primary["source_url"] or "https://x.com/home",
                generated_text=draft_text,
                variants_json=gen.get("variants_json"),
                tweet_metrics=f"Swarm · Postman · {'Thread' if chosen_mode == 'thread' else 'Post'}",
                urgency_score=urgency,
                status=target_status,
                scheduled_for=sched_utc,
                error_message=gen.get("topic_summary") or primary["topic"],
            )
            mark_knowledge_used_by_postman(db, tenant_id=tenant_id, entry_ids=[primary["id"]])
            return target_status
        finally:
            db.close()

    saved_status = await asyncio.to_thread(_save_post)
    state.emit_tenant_event(
        tenant_id,
        "queue_changed",
        {"tweet_id": tweet_id, "source": "postman", "status": saved_status},
    )
    state.emit_tenant_event(tenant_id, "knowledge_updated", {"used_id": primary["id"]})
    return f"Drafted {chosen_mode} from Knowledge Repo note '{primary['topic'][:48]}' into {saved_status.replace('_', ' ')}."


async def run_reply_guy_agent(tenant_id: str, settings: Dict[str, Any], manual: bool = False) -> str:
    """
    Reply Guy: Scrapes recent replies/mentions on the user's own posts, evaluates them
    in 1 batched AI call, and drafts contextual replies into the Review Queue.
    """
    ctx = await asyncio.to_thread(_load_tenant_agent_context, tenant_id)
    if not ctx["auto_pilot"] and ctx["pending_count"] >= ctx["max_pending_queue"]:
        return f"Skipped: Review queue is full ({ctx['pending_count']}/{ctx['max_pending_queue']} pending)."

    worker, resolved_handle = await _ensure_browser_logged_in(tenant_id)
    own_handle = (resolved_handle or ctx["linked_username"] or "").strip().lstrip("@")
    if not worker:
        return "Skipped: X browser session is not connected."
    if not own_handle:
        return "Skipped: connect your X account first so Reply Guy knows your @handle."

    max_replies = max(1, min(5, int(settings.get("max_replies_per_run", 3))))
    async with state.get_browser_semaphore():
        mentions = await asyncio.wait_for(
            worker.scrape_own_post_replies(own_handle=own_handle, limit=max_replies + 3),
            timeout=60.0,
        )
    if not mentions:
        return "No new replies on your posts found."

    def _dedup_and_filter():
        db = SessionLocal()
        try:
            ids = [str(m.get("tweet_id") or m.get("id") or "").strip() for m in mentions]
            processed = get_processed_tweet_ids_batch(db, ids, tenant_id=tenant_id)
            clean: List[Dict[str, Any]] = []
            for m in mentions:
                tid = str(m.get("tweet_id") or m.get("id") or "").strip()
                if not tid or tid in processed:
                    continue
                cand = {
                    "tweet_id": tid,
                    "author": m.get("author") or "unknown",
                    "text": m.get("text") or "",
                    "url": m.get("url") or f"https://x.com/i/status/{tid}",
                    "extra_context": m.get("parent_context") or f"Reply to @{own_handle}",
                }
                skip_now, _ = ai_engine.should_prefilter_skip(cand)
                if skip_now:
                    continue
                clean.append(cand)
            return clean
        finally:
            db.close()

    candidates = await asyncio.to_thread(_dedup_and_filter)
    if not candidates:
        return "All recent replies/mentions were already handled or filtered."

    batch_input = candidates[:8]
    batch_results = await ai_engine.evaluate_tweets_batch(
        tweets=batch_input,
        model_name=ctx["selected_model"],
        custom_key=ctx["custom_key"],
        search_query=f"Replies to @{own_handle} | {ctx['base_search_query']}",
        persona_prompt=ctx["persona_prompt"],
        learning_memory=ctx["learning_memory"],
        include_variants=False,
        tenant_id=tenant_id,
        task_type="agent:reply_guy",
    )

    def _persist_replies() -> int:
        db = SessionLocal()
        try:
            cfg = get_agent_config(db, tenant_id=tenant_id) if ctx["auto_pilot"] else None
            recent_texts = list(ctx["recent_reply_texts"])
            drafted = 0
            dirty = False

            for cand in batch_input:
                if drafted >= max_replies:
                    break
                if not ctx["auto_pilot"] and (ctx["pending_count"] + drafted) >= ctx["max_pending_queue"]:
                    break
                tid = cand["tweet_id"]
                ai_res = batch_results.get(tid)
                if not ai_res or not ai_res.get("should_reply") or not ai_res.get("reply_text"):
                    continue
                reply_text = ai_res["reply_text"]
                if is_text_too_similar_to_list(reply_text, recent_texts):
                    continue
                recent_texts.append(reply_text)
                urgency = int(ai_res.get("urgency_score", 6) or 6)
                target_status = "scheduled" if ctx["auto_pilot"] else "pending_approval"
                sched_utc = (
                    compute_random_schedule_time(db, cfg, urgency_score=urgency)
                    if (ctx["auto_pilot"] and cfg is not None)
                    else None
                )
                record_processed_tweet(
                    db=db,
                    tweet_id=tid,
                    tenant_id=tenant_id,
                    action_type="reply",
                    tweet_text=cand["text"],
                    tweet_author=cand["author"],
                    tweet_url=cand["url"],
                    generated_text=reply_text,
                    variants_json=ai_res.get("variants_json"),
                    tweet_metrics="Swarm · Reply Guy",
                    should_like=bool(ai_res.get("should_like", False)),
                    urgency_score=urgency,
                    status=target_status,
                    scheduled_for=sched_utc,
                    error_message=ai_res.get("reasoning"),
                    commit=False,
                )
                drafted += 1
                dirty = True

            if dirty:
                db.commit()
            return drafted
        finally:
            db.close()

    drafted_count = await asyncio.to_thread(_persist_replies)
    if drafted_count:
        state.emit_tenant_event(
            tenant_id,
            "queue_changed",
            {"source": "reply_guy", "count": drafted_count},
        )
    return f"Drafted {drafted_count} reply/replies to comments on your posts."


async def run_commentator_agent(tenant_id: str, settings: Dict[str, Any], manual: bool = False) -> str:
    """
    Commentator: Scrapes trending niche posts, applies $0 spam filter + batch SQL dedup,
    evaluates clean posts in ONE batched AI call, and stages high-signal comments.
    """
    ctx = await asyncio.to_thread(_load_tenant_agent_context, tenant_id)
    if not ctx["auto_pilot"] and ctx["pending_count"] >= ctx["max_pending_queue"]:
        return f"Skipped: Review queue is full ({ctx['pending_count']}/{ctx['max_pending_queue']} pending)."

    worker, _ = await _ensure_browser_logged_in(tenant_id)
    if not worker:
        return "Skipped: X browser session is not connected."

    query = state.get_active_search_query(tenant_id) or ctx["base_search_query"] or "AI & Tech"
    if ctx["smart_query_enabled"] and not state.get_active_search_query(tenant_id):
        try:
            query = await ai_engine.generate_smart_search_query(
                niche_topic=query,
                recent_tweets=[],
                model_name=ctx["selected_model"],
                custom_key=ctx["custom_key"],
                tenant_id=tenant_id,
                task_type="agent:commentator",
            )
            state.set_active_search_query(tenant_id, query)
        except Exception:
            pass

    max_comments = max(1, min(5, int(settings.get("max_comments_per_run", 3))))
    async with state.get_browser_semaphore():
        tweets = await asyncio.wait_for(
            worker.scrape_feed(search_query=query, limit=max(6, max_comments + 4)),
            timeout=60.0,
        )
    if not tweets:
        return f"No fresh niche posts found for '{query}'."

    def _dedup_and_prefilter():
        db = SessionLocal()
        try:
            ids = [str(t.get("tweet_id") or t.get("id") or "").strip() for t in tweets]
            processed = get_processed_tweet_ids_batch(db, ids, tenant_id=tenant_id)
            clean: List[Dict[str, Any]] = []
            dirty = False
            for t in tweets:
                tid = str(t.get("tweet_id") or t.get("id") or "").strip()
                if not tid or tid in processed:
                    continue
                cand = dict(t)
                cand["tweet_id"] = tid
                skip_now, skip_reason = ai_engine.should_prefilter_skip(cand)
                if skip_now:
                    record_processed_tweet(
                        db=db,
                        tweet_id=tid,
                        tenant_id=tenant_id,
                        action_type="reply",
                        tweet_text=cand.get("text"),
                        tweet_author=cand.get("author"),
                        tweet_url=cand.get("url"),
                        media_url=cand.get("media_url"),
                        generated_text=None,
                        variants_json=None,
                        tweet_metrics=cand.get("metrics"),
                        status="skipped",
                        error_message=skip_reason,
                        commit=False,
                    )
                    dirty = True
                    continue
                clean.append(cand)
            if dirty:
                db.commit()
            return clean
        finally:
            db.close()

    clean_candidates = await asyncio.to_thread(_dedup_and_prefilter)
    if not clean_candidates:
        return f"No un-evaluated quality posts found for '{query}'."

    batch_input = clean_candidates[:8]
    batch_results = await ai_engine.evaluate_tweets_batch(
        tweets=batch_input,
        model_name=ctx["selected_model"],
        custom_key=ctx["custom_key"],
        search_query=query,
        persona_prompt=ctx["persona_prompt"],
        learning_memory=ctx["learning_memory"],
        include_variants=False,
        tenant_id=tenant_id,
        task_type="agent:commentator",
    )

    def _persist_comments() -> int:
        db = SessionLocal()
        try:
            cfg = get_agent_config(db, tenant_id=tenant_id) if ctx["auto_pilot"] else None
            recent_texts = list(ctx["recent_reply_texts"])
            drafted = 0
            dirty = False

            for cand in batch_input:
                tid = cand["tweet_id"]
                ai_res = batch_results.get(tid)
                if not ai_res:
                    continue
                if ai_res.get("raw_response") == "NO_API_KEY":
                    break
                if not ai_res.get("should_reply") or not ai_res.get("reply_text"):
                    record_processed_tweet(
                        db=db,
                        tweet_id=tid,
                        tenant_id=tenant_id,
                        action_type="reply",
                        tweet_text=cand.get("text"),
                        tweet_author=cand.get("author"),
                        tweet_url=cand.get("url"),
                        media_url=cand.get("media_url"),
                        generated_text=None,
                        variants_json=None,
                        tweet_metrics=cand.get("metrics"),
                        status="skipped",
                        error_message=ai_res.get("reasoning") or "Filtered by Commentator",
                        commit=False,
                    )
                    dirty = True
                    continue

                if drafted >= max_comments:
                    continue
                if not ctx["auto_pilot"] and (ctx["pending_count"] + drafted) >= ctx["max_pending_queue"]:
                    continue

                reply_text = ai_res["reply_text"]
                if is_text_too_similar_to_list(reply_text, recent_texts):
                    continue
                recent_texts.append(reply_text)
                urgency = int(ai_res.get("urgency_score", 5) or 5)
                target_status = "scheduled" if ctx["auto_pilot"] else "pending_approval"
                sched_utc = (
                    compute_random_schedule_time(db, cfg, urgency_score=urgency)
                    if (ctx["auto_pilot"] and cfg is not None)
                    else None
                )
                metrics_tag = (
                    f"Swarm · Commentator · {cand.get('metrics')}"
                    if cand.get("metrics")
                    else "Swarm · Commentator"
                )
                record_processed_tweet(
                    db=db,
                    tweet_id=tid,
                    tenant_id=tenant_id,
                    action_type="reply",
                    tweet_text=cand.get("text"),
                    tweet_author=cand.get("author"),
                    tweet_url=cand.get("url"),
                    media_url=cand.get("media_url"),
                    generated_text=reply_text,
                    variants_json=ai_res.get("variants_json"),
                    tweet_metrics=metrics_tag,
                    should_like=bool(ai_res.get("should_like", False)),
                    urgency_score=urgency,
                    status=target_status,
                    scheduled_for=sched_utc,
                    error_message=ai_res.get("reasoning"),
                    commit=False,
                )
                drafted += 1
                dirty = True

            if dirty:
                db.commit()
            return drafted
        finally:
            db.close()

    drafted_count = await asyncio.to_thread(_persist_comments)
    if drafted_count:
        state.emit_tenant_event(
            tenant_id,
            "queue_changed",
            {"source": "commentator", "count": drafted_count},
        )
    return f"Drafted {drafted_count} niche comment(s) for '{query}'."


async def run_curator_agent(tenant_id: str, settings: Dict[str, Any], manual: bool = False) -> str:
    """
    Curator: Scans VIP accounts and either auto-likes within anti-detection caps
    (when `auto_execute=True`) or stages Like actions into the Review Queue.
    """
    vip_accounts = [str(h or "").strip().lstrip("@") for h in (settings.get("vip_accounts") or []) if str(h or "").strip()]
    if not vip_accounts:
        return "Add at least one VIP @handle on the Curator card to start curating."

    ctx = await asyncio.to_thread(_load_tenant_agent_context, tenant_id)
    worker, _ = await _ensure_browser_logged_in(tenant_id)
    if not worker:
        return "Skipped: X browser session is not connected."

    auto_execute = bool(settings.get("auto_execute", False))
    max_items = max(1, min(5, int(settings.get("max_items_per_run", 3))))

    async with state.get_browser_semaphore():
        tweets = await asyncio.wait_for(
            worker.scrape_vip_tweets(vip_handles=vip_accounts, limit=max_items + 3),
            timeout=60.0,
        )
    if not tweets:
        return "No recent VIP posts found."

    def _dedup_vips():
        db = SessionLocal()
        try:
            ids = [str(t.get("tweet_id") or t.get("id") or "").strip() for t in tweets]
            processed = get_processed_tweet_ids_batch(db, ids, tenant_id=tenant_id)
            clean: List[Dict[str, Any]] = []
            for t in tweets:
                tid = str(t.get("tweet_id") or t.get("id") or "").strip()
                if not tid or tid in processed:
                    continue
                clean.append({
                    "tweet_id": tid,
                    "author": t.get("author") or "unknown",
                    "text": t.get("text") or "",
                    "url": t.get("url") or f"https://x.com/i/status/{tid}",
                })
            return clean
        finally:
            db.close()

    unseen = await asyncio.to_thread(_dedup_vips)
    if not unseen:
        return "All recent VIP posts were already curated."

    daily_rem = max(0, ctx["daily_cap"] - ctx["daily_used"])
    hourly_rem = max(0, ctx["hourly_cap"] - ctx["hourly_used"])
    queue_room = max(0, ctx["max_pending_queue"] - ctx["pending_count"])

    results_to_persist: List[Dict[str, Any]] = []
    auto_executed = 0
    queued_count = 0

    for item in unseen[:max_items]:
        if auto_execute and daily_rem > 0 and hourly_rem > 0:
            async with state.get_browser_semaphore():
                ok = await asyncio.wait_for(
                    worker.curate_tweet(item["url"], do_like=True, do_repost=False),
                    timeout=45.0,
                )
            if ok:
                daily_rem -= 1
                hourly_rem -= 1
                auto_executed += 1
            results_to_persist.append({
                "item": item,
                "status": "posted" if ok else "failed",
                "generated_text": "[Auto-liked by Curator]",
                "error_message": None if ok else (getattr(worker, "last_error", None) or "Curate action failed"),
            })
        elif ctx["auto_pilot"] or queue_room > 0:
            queue_room = max(0, queue_room - 1)
            queued_count += 1
            results_to_persist.append({
                "item": item,
                "status": "pending_approval",
                "generated_text": "[Curator] Like VIP post",
                "error_message": None,
            })

    def _save_curation():
        if not results_to_persist:
            return
        db = SessionLocal()
        try:
            for rec in results_to_persist:
                it = rec["item"]
                record_processed_tweet(
                    db=db,
                    tweet_id=it["tweet_id"],
                    tenant_id=tenant_id,
                    action_type="like",
                    tweet_text=it["text"],
                    tweet_author=it["author"],
                    tweet_url=it["url"],
                    generated_text=rec["generated_text"],
                    tweet_metrics="Swarm · Curator",
                    status=rec["status"],
                    error_message=rec["error_message"],
                    commit=False,
                )
            db.commit()
        finally:
            db.close()

    await asyncio.to_thread(_save_curation)

    total_handled = len(results_to_persist)
    if total_handled:
        state.emit_tenant_event(
            tenant_id,
            "queue_changed",
            {"source": "curator", "count": total_handled},
        )
    if auto_executed and not queued_count:
        return f"Curator auto-liked {auto_executed} VIP post(s)."
    if auto_executed and queued_count:
        return f"Curator auto-liked {auto_executed} VIP post(s) and queued {queued_count} for review."
    if queued_count:
        return f"Curator queued {queued_count} VIP post(s) for review."
    return "Curator skipped: anti-detection caps or review queue limit reached."


_AGENT_RUNNERS = {
    "scout": run_scout_agent,
    "postman": run_postman_agent,
    "reply_guy": run_reply_guy_agent,
    "commentator": run_commentator_agent,
    "curator": run_curator_agent,
}


async def run_swarm_agent(
    tenant_id: str,
    agent_name: str,
    manual: bool = False,
) -> Dict[str, Any]:
    """
    Unified entry point for executing any of the 5 Swarm specialist agents.
    Checks global pause, suspension, subscription, active hours, per-agent token budgets,
    prevents overlapping runs, updates DB state, and emits SSE updates.
    """
    runner = _AGENT_RUNNERS.get(agent_name)
    if not runner:
        raise ValueError(f"Unknown swarm agent: {agent_name}")

    lock = _get_agent_lock(tenant_id, agent_name)
    if lock.locked():
        return {"status": "busy", "message": f"{agent_name} is already running."}

    async with lock:
        def _preflight_and_claim() -> Dict[str, Any]:
            db = SessionLocal()
            try:
                ps = get_platform_settings(db)
                if not manual and bool(getattr(ps, "global_pause_bots", False)):
                    return {"proceed": False, "status": "skipped", "summary": "Global bot pause is active."}

                cfg = get_agent_config(db, tenant_id=tenant_id)
                if not manual and bool(getattr(cfg, "is_suspended", False)):
                    return {"proceed": False, "status": "skipped", "summary": "Tenant is suspended."}

                sub_ok, sub_status = is_tenant_subscription_active(cfg)
                if not manual and not sub_ok:
                    return {
                        "proceed": False,
                        "status": "skipped",
                        "summary": f"Subscription inactive ({sub_status}).",
                    }

                ensure_default_swarm_agents(db, tenant_id)
                row = (
                    db.query(AgentWorkerConfig)
                    .filter(
                        AgentWorkerConfig.tenant_id == tenant_id,
                        AgentWorkerConfig.agent_name == agent_name,
                    )
                    .first()
                )
                if not manual and (not row or not row.is_enabled):
                    return {"proceed": False, "status": "skipped", "summary": "Agent is paused."}

                settings = _load_agent_settings(row)
                start_hr = cfg.active_hours_start if cfg.active_hours_start is not None else 8
                end_hr = cfg.active_hours_end if cfg.active_hours_end is not None else 23
                if not manual and not is_within_active_hours(start_hr, end_hr):
                    summary = f"Outside active hours ({start_hr:02d}:00-{end_hr:02d}:00); waiting."
                    mark_swarm_agent_state(
                        db,
                        tenant_id,
                        agent_name,
                        status="idle",
                        summary=summary,
                        increment_run=True,
                    )
                    return {"proceed": False, "status": "idle", "summary": summary}

                mark_swarm_agent_state(db, tenant_id, agent_name, status="running")
                return {"proceed": True, "settings": settings}
            finally:
                db.close()

        pre = await asyncio.to_thread(_preflight_and_claim)
        if not pre["proceed"]:
            return {"status": pre["status"], "agent_name": agent_name, "summary": pre["summary"], "message": pre["summary"]}

        settings = pre["settings"]
        state.emit_tenant_event(tenant_id, "swarm_updated", {"agent_name": agent_name, "status": "running"})

        if agent_name in ("scout", "postman", "reply_guy", "commentator"):
            budget_ok, used_tok, cap_tok = await ai_engine.async_check_agent_token_budget(
                tenant_id=tenant_id,
                agent_name=agent_name,
                max_tokens_daily=settings.get("max_tokens_daily"),
            )
            if not budget_ok:
                summary = f"Daily AI token budget reached ({used_tok:,}/{cap_tok:,}); resets at UTC midnight."

                def _mark_budget_idle():
                    db = SessionLocal()
                    try:
                        row = (
                            db.query(AgentWorkerConfig)
                            .filter(
                                AgentWorkerConfig.tenant_id == tenant_id,
                                AgentWorkerConfig.agent_name == agent_name,
                            )
                            .first()
                        )
                        next_status = "idle" if (row and row.is_enabled) else "paused"
                        mark_swarm_agent_state(
                            db,
                            tenant_id=tenant_id,
                            agent_name=agent_name,
                            status=next_status,
                            summary=summary,
                            increment_run=not manual,
                        )
                    finally:
                        db.close()

                await asyncio.to_thread(_mark_budget_idle)
                state.emit_tenant_event(
                    tenant_id,
                    "swarm_updated",
                    {"agent_name": agent_name, "status": "idle", "summary": summary},
                )
                return {"status": "ok", "agent_name": agent_name, "summary": summary}

        try:
            summary = await runner(tenant_id, settings, manual=manual)

            def _mark_done():
                db = SessionLocal()
                try:
                    row = (
                        db.query(AgentWorkerConfig)
                        .filter(
                            AgentWorkerConfig.tenant_id == tenant_id,
                            AgentWorkerConfig.agent_name == agent_name,
                        )
                        .first()
                    )
                    next_status = "idle" if (row and row.is_enabled) else "paused"
                    mark_swarm_agent_state(
                        db,
                        tenant_id=tenant_id,
                        agent_name=agent_name,
                        status=next_status,
                        summary=summary,
                        increment_run=True,
                    )
                    return next_status
                finally:
                    db.close()

            final_status = await asyncio.to_thread(_mark_done)
            state.emit_tenant_event(
                tenant_id,
                "swarm_updated",
                {"agent_name": agent_name, "status": final_status, "summary": summary},
            )
            return {"status": "ok", "agent_name": agent_name, "summary": summary}

        except Exception as exc:
            err_msg = str(exc)[:500]
            logger.error(f"Swarm agent {agent_name} failed for {tenant_id}: {exc}", exc_info=True)

            def _mark_err():
                db = SessionLocal()
                try:
                    mark_swarm_agent_state(
                        db,
                        tenant_id=tenant_id,
                        agent_name=agent_name,
                        status="error",
                        error=err_msg,
                        increment_run=True,
                    )
                finally:
                    db.close()

            await asyncio.to_thread(_mark_err)
            state.emit_tenant_event(
                tenant_id,
                "swarm_updated",
                {"agent_name": agent_name, "status": "error", "error": err_msg},
            )
            return {"status": "error", "agent_name": agent_name, "error": err_msg}
