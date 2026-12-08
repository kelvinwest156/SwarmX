"""
AI Client and API Management Service for X-VibeBot.
Handles Google Gemini and DeepSeek client instantiation, model discovery,
credential health checks, token accounting, and payload sanitization.
"""

import os
import re
import time
import random
import asyncio
import hashlib
import logging
import threading
import weakref
from collections import OrderedDict
from typing import Optional, Dict, Any, List, Tuple, Callable, Awaitable, TypeVar

logger = logging.getLogger("x_vibebot.services.ai_client")


def _scrub(text: Any) -> str:
    """Lazily delegates to core.security.scrub_secrets to avoid circular imports with core.__init__."""
    from core.security import scrub_secrets as _sec_scrub
    return _sec_scrub(text)

# Per-tenant bounded LRU cache for last known responsive Gemini model (prevents cross-tenant BYOK leakage)
_last_working_gemini_model: Optional[str] = None
_MAX_MODEL_CACHE = 128
_tenant_working_gemini_models: "OrderedDict[str, str]" = OrderedDict()
_model_cache_lock = threading.Lock()


def get_cached_working_gemini_model(tenant_id: Optional[str] = "default") -> Optional[str]:
    eff_tid = (tenant_id or "default").strip() or "default"
    with _model_cache_lock:
        val = _tenant_working_gemini_models.get(eff_tid)
        if val:
            _tenant_working_gemini_models.move_to_end(eff_tid)
        return val


def set_cached_working_gemini_model(tenant_id: Optional[str], model_name: Optional[str]) -> None:
    if not model_name:
        return
    eff_tid = (tenant_id or "default").strip() or "default"
    with _model_cache_lock:
        _tenant_working_gemini_models[eff_tid] = model_name
        _tenant_working_gemini_models.move_to_end(eff_tid)
        while len(_tenant_working_gemini_models) > _MAX_MODEL_CACHE:
            _tenant_working_gemini_models.popitem(last=False)

# Bounded LRU cache for HTTP/SDK clients keyed by (provider, key_hash)
_MAX_CLIENT_CACHE = 32
_client_cache: "OrderedDict[Tuple[str, str], Any]" = OrderedDict()
_client_cache_lock = threading.Lock()

# Conservative DB failure grace state for check_tenant_token_budget
_BUDGET_GRACE_LIMIT = 2
_BUDGET_GRACE_WINDOW_SECONDS = 300.0
_BUDGET_GRACE_CAP = 15000
_budget_db_failures: "OrderedDict[str, Tuple[int, float]]" = OrderedDict()
_budget_db_lock = threading.Lock()

_MAX_IMAGE_BYTES = 6_000_000
_ALLOWED_IMAGE_MIME_TYPES = frozenset({
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
})

_PLACEHOLDER_KEYS = frozenset({
    "your_gemini_api_key_here",
    "your_deepseek_api_key_here",
})


KNOWN_GEMINI_MODELS: List[Dict[str, str]] = [
    {
        "id": "gemini-2.5-flash-lite",
        "name": "Gemini 2.5 Flash-Lite (Recommended - High Quota)",
        "description": "Fast, cost-efficient Flash-Lite model with dedicated per-model RPM/RPD budget."
    },
    {
        "id": "gemini-3.1-flash-lite",
        "name": "Gemini 3.1 Flash-Lite (High Throughput)",
        "description": "Latest high-speed Flash-Lite model optimized for rapid evaluations & drafts."
    },
    {
        "id": "gemini-3-flash-preview",
        "name": "Gemini 3 Flash Preview",
        "description": "Next-generation Gemini 3 Flash reasoning and multimodal model."
    },
    {
        "id": "gemini-2.5-flash",
        "name": "Gemini 2.5 Flash",
        "description": "Balanced Gemini 2.5 Flash workhorse model."
    },
]

_DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-lite"
_GEMINI_FALLBACK_ORDER = (
    "gemini-2.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash",
    "gemini-3-flash-preview",
)
_RETIRED_GEMINI_MODELS = frozenset({
    "gemini-1.5-flash",
    "gemini-1.5-flash-8b",
    "gemini-1.5-pro",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-3.8-flash",
})
_GEMINI_MODEL_PATTERN = re.compile(r"^gemini-[a-z0-9.\-]+$")
_VALID_DEEPSEEK_MODELS = frozenset({"deepseek-chat", "deepseek-reasoner"})

KNOWN_DEEPSEEK_MODELS: List[Dict[str, str]] = [
    {
        "id": "deepseek-chat",
        "name": "DeepSeek-V3 (deepseek-chat - Recommended)",
        "description": "High-speed flagship conversational model for authentic X replies & threads."
    },
    {
        "id": "deepseek-reasoner",
        "name": "DeepSeek-R1 (deepseek-reasoner)",
        "description": "Advanced reasoning model for deep strategic analysis."
    }
]


def _resolve_tenant_db_key(tenant_id: Optional[str]) -> Optional[str]:
    """
    Resolves and decrypts a tenant's BYOK API key strictly for the supplied `tenant_id`.
    Returns None when `tenant_id` is omitted or no key is stored — never reads across tenants.
    """
    clean_tid = (tenant_id or "").strip()
    if not clean_tid:
        return None
    try:
        from database import SessionLocal, get_decrypted_api_key
        from models import AgentConfig

        db = SessionLocal()
        try:
            cfg = db.query(AgentConfig).filter(AgentConfig.tenant_id == clean_tid).first()
            if cfg:
                dec = get_decrypted_api_key(cfg)
                if dec and dec not in _PLACEHOLDER_KEYS:
                    return dec
        finally:
            db.close()
    except Exception as e:
        logger.debug(f"Tenant DB key lookup notice for '{clean_tid}': {_scrub(e)}")
    return None


def _resolve_api_key(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Optional[str]:
    """
    Resolves an API key for `provider` ('gemini' | 'deepseek') without mutating os.environ.
    Priority: custom_key (matching provider) -> tenant DB BYOK key (when tenant_id given) -> env var.
    """
    prov = (provider or "deepseek").strip().lower()
    ck = custom_key.strip() if isinstance(custom_key, str) else ""

    if ck:
        if ck in _PLACEHOLDER_KEYS:
            return None
        if prov == "gemini" and ck.startswith("sk-"):
            return None
        if prov == "deepseek" and ck.startswith("AIza"):
            return None
        return ck

    if tenant_id:
        tkey = _resolve_tenant_db_key(tenant_id)
        if tkey:
            if prov == "gemini" and not tkey.startswith("sk-"):
                return tkey
            if prov == "deepseek" and tkey.startswith("sk-"):
                return tkey

    if prov == "gemini":
        env_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    else:
        env_key = (os.getenv("DEEPSEEK_API_KEY") or "").strip()

    if not env_key or env_key in _PLACEHOLDER_KEYS:
        return None
    return env_key


def _close_client_best_effort(provider: str, client: Any) -> None:
    """Schedules or performs best-effort cleanup of an evicted sync/async SDK client."""
    if client is None:
        return
    try:
        if provider == "deepseek":
            if hasattr(client, "close"):
                try:
                    loop = asyncio.get_running_loop()
                    loop.create_task(client.close())
                except RuntimeError:
                    pass
        elif provider == "gemini":
            aio = getattr(client, "aio", None)
            if aio and hasattr(aio, "aclose"):
                try:
                    loop = asyncio.get_running_loop()
                    loop.create_task(aio.aclose())
                except RuntimeError:
                    pass
            if hasattr(client, "close"):
                client.close()
    except Exception:
        pass


async def close_ai_clients() -> None:
    """Cleanly closes all cached HTTP/SDK clients on application shutdown."""
    with _client_cache_lock:
        entries = list(_client_cache.items())
        _client_cache.clear()

    for (provider, _), client in entries:
        try:
            if provider == "deepseek":
                if hasattr(client, "close"):
                    res = client.close()
                    if asyncio.iscoroutine(res):
                        await res
            elif provider == "gemini":
                aio = getattr(client, "aio", None)
                if aio and hasattr(aio, "aclose"):
                    await aio.aclose()
                if hasattr(client, "close"):
                    client.close()
        except Exception as e:
            logger.debug(f"Client shutdown cleanup notice ({provider}): {_scrub(e)}")


def sanitize_model_for_provider(provider: str, model_name: Optional[str] = None) -> str:
    """
    Ensures the model name sent to an AI provider is always valid for that specific provider.
    Eliminates 400 Bad Request errors when switching providers or running autonomous mode.
    """
    if provider == "deepseek":
        if model_name:
            clean = model_name.strip().lower()
            if clean in _VALID_DEEPSEEK_MODELS:
                return clean
        env_ds = (os.getenv("DEEPSEEK_MODEL") or "deepseek-chat").strip().lower()
        return env_ds if env_ds in _VALID_DEEPSEEK_MODELS else "deepseek-chat"
    elif provider == "gemini":
        if model_name:
            clean = model_name.strip().lower().removeprefix("models/")
            if clean in _RETIRED_GEMINI_MODELS:
                return _DEFAULT_GEMINI_MODEL
            if _GEMINI_MODEL_PATTERN.match(clean):
                return clean
        env_gem = (os.getenv("GEMINI_MODEL") or _DEFAULT_GEMINI_MODEL).strip().lower().removeprefix("models/")
        if env_gem not in _RETIRED_GEMINI_MODELS and _GEMINI_MODEL_PATTERN.match(env_gem):
            return env_gem
        return _DEFAULT_GEMINI_MODEL
    return model_name or "deepseek-chat"


def get_active_provider(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> str:
    """Determines whether to use DeepSeek or Google Gemini based on keys/config."""
    if custom_key and isinstance(custom_key, str) and custom_key.strip():
        if custom_key.strip().startswith("AIza"):
            return "gemini"
        return "deepseek"

    if tenant_id:
        tkey = _resolve_tenant_db_key(tenant_id)
        if tkey:
            return "gemini" if not tkey.startswith("sk-") else "deepseek"

    provider = (os.getenv("AI_PROVIDER") or "deepseek").strip().lower()
    if provider == "gemini":
        return "gemini"
    return "deepseek"


# ==============================================================================
# AI Rate-Limit Governor, Pacer, Provider Circuit-Breaker & Singleflight
# ==============================================================================

T = TypeVar("T")

_governor_lock = threading.Lock()
_loop_governor_state: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, Dict[str, Any]]" = (
    weakref.WeakKeyDictionary()
)
# Keyed by (provider, key_hash, clean_model_or_wildcard) so Gemini per-project/per-model quotas isolate cleanly
_provider_cooldown_until: Dict[Tuple[str, str, str], float] = {}
# Keyed by (provider, key_hash) -> monotonic deadline to enforce ~14 RPM (4.2s) Free-Tier pacing
_free_tier_pacing_until: Dict[Tuple[str, str], float] = {}


def _get_loop_state() -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    with _governor_lock:
        st = _loop_governor_state.get(loop)
        if st is None:
            st = {
                "semaphores": {},
                "pace_locks": {},
                "next_slot_at": {},
                "singleflight": {},
            }
            _loop_governor_state[loop] = st
        return st


def _key_fingerprint(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Optional[Tuple[str, str]]:
    """Returns a non-reversible (provider, sha256[:16]) fingerprint for governor isolation."""
    prov = (provider or "deepseek").strip().lower()
    api_key = _resolve_api_key(prov, custom_key=custom_key, tenant_id=tenant_id)
    if not api_key:
        return None
    digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]
    return (prov, digest)


def is_ai_rate_limit_error(exc_or_msg: Any) -> bool:
    """Detects HTTP 429 / RESOURCE_EXHAUSTED / RPM rate-limit errors (without masking low balance)."""
    if exc_or_msg is None:
        return False
    status_code = getattr(exc_or_msg, "status_code", None)
    if status_code is None:
        resp = getattr(exc_or_msg, "response", None)
        status_code = getattr(resp, "status_code", None) if resp is not None else None
    if status_code == 429:
        return True

    raw = str(exc_or_msg)
    lower = raw.lower()
    if "insufficient balance" in lower and "429" not in lower and "rate_limit" not in lower:
        return False
    return (
        "429" in lower
        or "resource_exhausted" in lower
        or "rate_limit" in lower
        or "rate limit" in lower
        or "too many requests" in lower
        or "requests per min" in lower
    )


def extract_retry_after_seconds(exc_or_msg: Any, default: float = 35.0) -> float:
    """Extracts retry-after seconds from headers or error text, clamped cleanly to [5, 90]."""
    try:
        resp = getattr(exc_or_msg, "response", None)
        headers = getattr(resp, "headers", None) if resp is not None else None
        if headers:
            ra = headers.get("retry-after") or headers.get("Retry-After")
            if ra is not None:
                val = float(str(ra).strip())
                return max(5.0, min(90.0, val))
    except Exception:
        pass

    raw = str(exc_or_msg or "")
    m = re.search(
        r'(?:retry[_\s\-]*(?:in|after|delay)["\']?\s*[:=]?\s*["\']?)(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)?',
        raw,
        flags=re.IGNORECASE,
    )
    if m:
        try:
            return max(5.0, min(90.0, float(m.group(1))))
        except Exception:
            pass
    return max(5.0, min(90.0, float(default)))


def classify_ai_quota_error(exc_or_msg: Any) -> Dict[str, Any]:
    """
    Inspects Google Gemini QuotaFailure / RetryInfo or generic 429 payloads:
    - Detects PerDay / RPD / limit:0 exhaustion (do NOT retry with sleep)
    - Detects FreeTier quota dimensions (triggering conservative ~14 RPM pacing)
    - Extracts RetryInfo.retryDelay / retry-after seconds
    """
    raw = str(exc_or_msg or "")
    lower = raw.lower()
    retry_after = extract_retry_after_seconds(exc_or_msg, default=35.0)
    is_daily = bool(
        re.search(r"(?:perday|requestsperday|\brpd\b|per_day)", lower)
        or re.search(r'"?quotaValue"?\s*[:=]\s*"?0"?(?:\D|$)', raw)
        or re.search(r"\blimit\s*:\s*0(?:\D|$)", lower)
    )
    is_free_tier = ("freetier" in lower) or ("free_tier" in lower) or ("free tier" in lower)
    return {
        "is_daily": is_daily,
        "is_free_tier": is_free_tier,
        "retry_after": retry_after,
    }


def _normalize_cooldown_model(provider: str, model_name: Optional[str]) -> str:
    if not model_name:
        return "*"
    clean = str(model_name).strip().lower().removeprefix("models/")
    return clean or "*"


def mark_provider_rate_limited(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
    cooldown_sec: float = 35.0,
    model_name: Optional[str] = None,
) -> None:
    """Marks a (provider, key_hash, model_or_*) temporarily cooling down."""
    fp = _key_fingerprint(provider, custom_key=custom_key, tenant_id=tenant_id)
    if fp is None:
        return
    mkey = _normalize_cooldown_model(fp[0], model_name)
    full_key = (fp[0], fp[1], mkey)
    until = time.monotonic() + max(5.0, min(86400.0, float(cooldown_sec)))
    with _governor_lock:
        prev = _provider_cooldown_until.get(full_key, 0.0)
        if until > prev:
            _provider_cooldown_until[full_key] = until
        if len(_provider_cooldown_until) > 512:
            now = time.monotonic()
            for k in [kk for kk, v in _provider_cooldown_until.items() if v <= now]:
                _provider_cooldown_until.pop(k, None)


def mark_free_tier_pacing(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
    duration_sec: float = 900.0,
) -> None:
    """Enables adaptive Free-Tier RPM pacing (~4.2s / ~14 RPM) on a key for `duration_sec`."""
    fp = _key_fingerprint(provider, custom_key=custom_key, tenant_id=tenant_id)
    if fp is None:
        return
    until = time.monotonic() + max(30.0, float(duration_sec))
    with _governor_lock:
        if until > _free_tier_pacing_until.get(fp, 0.0):
            _free_tier_pacing_until[fp] = until


def _is_model_cooling(fp: Tuple[str, str], clean_model: Optional[str], now: float) -> Tuple[bool, float]:
    wildcard_until = _provider_cooldown_until.get((fp[0], fp[1], "*"), 0.0)
    if wildcard_until > now:
        return True, round(wildcard_until - now, 2)
    if clean_model:
        model_until = _provider_cooldown_until.get((fp[0], fp[1], clean_model), 0.0)
        if model_until > now:
            return True, round(model_until - now, 2)
        if model_until > 0.0:
            _provider_cooldown_until.pop((fp[0], fp[1], clean_model), None)
    return False, 0.0


def get_healthy_gemini_models(
    preferred_model: Optional[str] = None,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
    limit: int = 2,
) -> List[str]:
    """
    Returns up to `limit` active, non-retired Gemini models that are NOT cooling down
    for this key/project, honoring Gemini's per-project/per-model quota isolation.
    """
    candidates_raw: List[str] = []
    cached = get_cached_working_gemini_model(tenant_id)
    if cached:
        candidates_raw.append(sanitize_model_for_provider("gemini", cached))
    if preferred_model and preferred_model != "auto":
        candidates_raw.append(sanitize_model_for_provider("gemini", preferred_model))
    candidates_raw.extend(_GEMINI_FALLBACK_ORDER)

    deduped = list(dict.fromkeys(m for m in candidates_raw if m and m not in _RETIRED_GEMINI_MODELS))
    fp = _key_fingerprint("gemini", custom_key=custom_key, tenant_id=tenant_id)
    if fp is None:
        return deduped[:limit]

    now = time.monotonic()
    healthy: List[str] = []
    with _governor_lock:
        for m in deduped:
            cooling, _ = _is_model_cooling(fp, m, now)
            if not cooling:
                healthy.append(m)
                if len(healthy) >= max(1, limit):
                    break
    return healthy


def is_provider_cooling_down(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
    model_name: Optional[str] = None,
) -> Tuple[bool, float]:
    """
    Returns (is_cooling, remaining_seconds) for (provider, key_hash[, model_name]).
    For Gemini without `model_name`, returns False as long as at least one healthy
    Flash/Flash-Lite model bucket remains available on that key.
    """
    prov = (provider or "deepseek").strip().lower()
    fp = _key_fingerprint(prov, custom_key=custom_key, tenant_id=tenant_id)
    if fp is None:
        return False, 0.0
    now = time.monotonic()

    if model_name is not None:
        clean_m = _normalize_cooldown_model(prov, model_name)
        with _governor_lock:
            return _is_model_cooling(fp, clean_m, now)

    if prov == "gemini":
        with _governor_lock:
            active_rems = [
                v - now
                for (p, kh, m), v in _provider_cooldown_until.items()
                if p == "gemini" and kh == fp[1] and v > now
            ]
            wildcard_rem = _provider_cooldown_until.get(("gemini", fp[1], "*"), 0.0) - now
        # Cool down Gemini provider-wide if wildcard is set or >= 2 distinct models hit 429
        if wildcard_rem > 0 or len(active_rems) >= 2:
            return True, round(min(active_rems), 2) if active_rems else 35.0
        return False, 0.0

    with _governor_lock:
        rems = [
            v - now
            for (p, kh, _), v in _provider_cooldown_until.items()
            if p == prov and kh == fp[1] and v > now
        ]
        if rems:
            return True, round(min(rems), 2)
    return False, 0.0


def has_alternate_provider(
    provider: str,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> bool:
    """Returns True if the secondary provider has a configured key and is NOT cooling down."""
    alt = "deepseek" if (provider or "").strip().lower() == "gemini" else "gemini"
    alt_fp = _key_fingerprint(alt, custom_key=custom_key, tenant_id=tenant_id)
    if alt_fp is None:
        return False
    cooling, _ = is_provider_cooling_down(alt, custom_key=custom_key, tenant_id=tenant_id)
    return not cooling


def clear_ai_governor_state() -> None:
    """Resets in-memory cooldowns and pacing slots (primarily for isolated tests)."""
    with _governor_lock:
        _provider_cooldown_until.clear()
        _free_tier_pacing_until.clear()
        _loop_governor_state.clear()


def _get_concurrency_limit(provider: str) -> int:
    if provider == "gemini":
        try:
            return max(1, int(os.getenv("AI_MAX_CONCURRENCY_GEMINI", "2")))
        except ValueError:
            return 2
    try:
        return max(1, int(os.getenv("AI_MAX_CONCURRENCY_DEEPSEEK", "4")))
    except ValueError:
        return 4


def get_effective_min_interval(
    provider: str,
    fp: Optional[Tuple[str, str]] = None,
    *,
    honor_env_override: bool = False,
) -> float:
    """
    Returns minimum inter-request spacing for a provider/key.
    Applies ~4.2s (~14 RPM) adaptive Free-Tier pacing whenever FreeTier quotas were triggered on `fp`.
    """
    prov = (provider or "deepseek").strip().lower()
    env_name = "AI_MIN_INTERVAL_GEMINI_SEC" if prov == "gemini" else "AI_MIN_INTERVAL_DEEPSEEK_SEC"
    raw_env = os.getenv(env_name)
    default_val = 1.1 if prov == "gemini" else 0.3

    try:
        base = max(0.0, float(raw_env)) if raw_env is not None else default_val
    except ValueError:
        base = default_val

    if honor_env_override and raw_env is not None:
        return base

    if prov == "gemini" and fp is not None:
        with _governor_lock:
            ft_until = _free_tier_pacing_until.get(fp, 0.0)
        if ft_until > time.monotonic():
            return max(base, 4.2)
    return base


async def _acquire_pacing_slot(fp: Tuple[str, str]) -> None:
    """Staggers consecutive requests on the same key cleanly without holding the lock while sleeping."""
    prov = fp[0]
    min_interval = get_effective_min_interval(prov, fp=fp, honor_env_override=True)
    if min_interval <= 0.0:
        return
    st = _get_loop_state()
    with _governor_lock:
        lock = st["pace_locks"].get(fp)
        if lock is None:
            lock = asyncio.Lock()
            st["pace_locks"][fp] = lock

    async with lock:
        now = time.monotonic()
        prev_next = st["next_slot_at"].get(fp, now)
        scheduled_at = max(now, prev_next)
        st["next_slot_at"][fp] = scheduled_at + min_interval
        wait_sec = scheduled_at - now

    if wait_sec > 0.0:
        await asyncio.sleep(wait_sec)


async def run_governed_ai_call(
    provider: str,
    coro_factory: Callable[[], Awaitable[T]],
    *,
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
    model_name: Optional[str] = None,
    timeout: float = 22.0,
    max_retries: int = 2,
) -> T:
    """
    Executes an async AI SDK call with:
    - Per-(provider, key_hash) concurrency semaphore + RPM spacing (adaptive 4.2s on Free Tier)
    - Per-model 429 cooldown circuit-breaker distinguishing PerMinute (RetryInfo) vs PerDay/limit:0
    - Immediate failover to another healthy model bucket or healthy alternate provider
    - Exponential backoff with jitter only for PerMinute limits when no fallback remains
    - Single transient retry for 502/503/504/timeout errors
    """
    prov = (provider or "deepseek").strip().lower()
    fp = _key_fingerprint(prov, custom_key=custom_key, tenant_id=tenant_id) or (prov, "default")

    st = _get_loop_state()
    with _governor_lock:
        sem = st["semaphores"].get(fp)
        if sem is None:
            sem = asyncio.Semaphore(_get_concurrency_limit(prov))
            st["semaphores"][fp] = sem

    last_err: Optional[BaseException] = None
    transient_retried = False
    rate_retries = 0

    while True:
        async with sem:
            await _acquire_pacing_slot(fp)
            try:
                return await asyncio.wait_for(coro_factory(), timeout=timeout)
            except asyncio.CancelledError:
                raise
            except asyncio.TimeoutError as te:
                last_err = te
                if not transient_retried:
                    transient_retried = True
                    await asyncio.sleep(0.8 + random.uniform(0.1, 0.5))
                    continue
                raise
            except Exception as exc:
                last_err = exc
                if is_ai_rate_limit_error(exc):
                    qinfo = classify_ai_quota_error(exc)
                    cooldown_sec = 3600.0 if qinfo["is_daily"] else qinfo["retry_after"]
                    mark_provider_rate_limited(
                        prov,
                        custom_key=custom_key,
                        tenant_id=tenant_id,
                        cooldown_sec=cooldown_sec,
                        model_name=model_name,
                    )
                    if prov == "gemini" and qinfo["is_free_tier"]:
                        mark_free_tier_pacing(prov, custom_key=custom_key, tenant_id=tenant_id)

                    if qinfo["is_daily"]:
                        logger.info(
                            f"{prov.capitalize()} model '{model_name or '*'}' hit daily RPD/tier quota; switching immediately without sleep."
                        )
                        raise

                    has_other_model = (
                        prov == "gemini"
                        and model_name is not None
                        and bool(get_healthy_gemini_models(None, custom_key=custom_key, tenant_id=tenant_id))
                    )
                    if has_other_model or has_alternate_provider(prov, custom_key=custom_key, tenant_id=tenant_id):
                        logger.info(
                            f"{prov.capitalize()} model '{model_name or '*'}' rate-limited ({int(cooldown_sec)}s cooldown); failing over immediately."
                        )
                        raise

                    if rate_retries < max_retries:
                        backoff = min(15.0, max(1.8 * (2 ** rate_retries), min(12.0, qinfo["retry_after"] * 0.25))) + random.uniform(0.3, 1.2)
                        rate_retries += 1
                        logger.info(
                            f"{prov.capitalize()} PerMinute rate limit (attempt {rate_retries}/{max_retries}); backing off {backoff:.2f}s..."
                        )
                        await asyncio.sleep(backoff)
                        continue
                    raise

                err_str = str(exc)
                err_lower = err_str.lower()
                is_fatal_auth = any(
                    tok in err_lower
                    for tok in ("401", "403", "400", "404", "not_found", "authentication", "api_key_invalid", "invalid_api_key", "permission_denied", "balance")
                )
                is_transient = (
                    not is_fatal_auth
                    and any(
                        tok in err_lower
                        for tok in ("502", "503", "504", "unavailable", "connection", "reset by peer", "temporarily", "overloaded")
                    )
                )
                if is_transient and not transient_retried:
                    transient_retried = True
                    await asyncio.sleep(0.8 + random.uniform(0.1, 0.5))
                    continue
                raise

    assert last_err is not None
    raise last_err


async def run_singleflight(key: str, coro_factory: Callable[[], Awaitable[T]]) -> T:
    """
    Coalesces concurrent identical in-flight async operations on the same event loop
    so cold-cache bursts trigger only 1 upstream AI/HTTP call.
    """
    st = _get_loop_state()
    sf: Dict[str, asyncio.Task] = st["singleflight"]
    existing = sf.get(key)
    if existing is not None and not existing.done():
        return await asyncio.shield(existing)

    task = asyncio.create_task(coro_factory())
    sf[key] = task

    def _cleanup(done_task: asyncio.Task) -> None:
        if sf.get(key) is done_task:
            sf.pop(key, None)

    task.add_done_callback(_cleanup)
    return await asyncio.shield(task)


def get_best_available_model(
    task_type: str = "general",
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Tuple[str, str]:
    """
    Intelligently determines the best provider and model for the task at execution time.
    Honors custom_key / tenant BYOK key / AI_PROVIDER preference, checks active 429 cooldown
    circuit-breakers, and fails over cleanly to the healthy alternate provider when available.
    """
    provider = get_active_provider(custom_key=custom_key, tenant_id=tenant_id)
    alt_provider = "gemini" if provider == "deepseek" else "deepseek"

    def _has_client(prov: str) -> bool:
        if prov == "deepseek":
            return bool(get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id))
        return bool(get_gemini_client(custom_key=custom_key, tenant_id=tenant_id))

    primary_ready = _has_client(provider)
    alt_ready = _has_client(alt_provider)

    if primary_ready:
        primary_cooling, _ = is_provider_cooling_down(provider, custom_key=custom_key, tenant_id=tenant_id)
        if primary_cooling and alt_ready:
            alt_cooling, _ = is_provider_cooling_down(alt_provider, custom_key=custom_key, tenant_id=tenant_id)
            if not alt_cooling:
                return alt_provider, sanitize_model_for_provider(alt_provider)
        return provider, sanitize_model_for_provider(provider)

    if alt_ready:
        return alt_provider, sanitize_model_for_provider(alt_provider)

    return "deepseek", "deepseek-chat"


def get_gemini_client(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
):
    """Returns a cached Google GenAI Client or None if unconfigured."""
    api_key = _resolve_api_key("gemini", custom_key=custom_key, tenant_id=tenant_id)
    if not api_key:
        return None

    key_hash = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
    cache_key = ("gemini", key_hash)
    with _client_cache_lock:
        cached = _client_cache.get(cache_key)
        if cached is not None:
            _client_cache.move_to_end(cache_key)
            return cached

    client = None
    try:
        from google import genai
        from google.genai import types
        client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                retry_options=types.HttpRetryOptions(attempts=1)
            )
        )
    except Exception:
        try:
            from google import genai
            client = genai.Client(api_key=api_key)
        except Exception as e:
            logger.error(f"Failed to create Google GenAI client: {_scrub(e)}")
            return None

    evicted: Optional[Tuple[str, Any]] = None
    with _client_cache_lock:
        existing = _client_cache.get(cache_key)
        if existing is not None:
            _client_cache.move_to_end(cache_key)
            _close_client_best_effort("gemini", client)
            return existing
        _client_cache[cache_key] = client
        _client_cache.move_to_end(cache_key)
        if len(_client_cache) > _MAX_CLIENT_CACHE:
            (ev_prov, _), ev_cli = _client_cache.popitem(last=False)
            evicted = (ev_prov, ev_cli)

    if evicted:
        _close_client_best_effort(evicted[0], evicted[1])
    return client


def get_deepseek_client(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
):
    """Returns a cached AsyncOpenAI client configured for DeepSeek or None."""
    api_key = _resolve_api_key("deepseek", custom_key=custom_key, tenant_id=tenant_id)
    if not api_key:
        return None

    base_url = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").strip()
    key_hash = hashlib.sha256(f"{base_url}|{api_key}".encode("utf-8")).hexdigest()
    cache_key = ("deepseek", key_hash)

    with _client_cache_lock:
        cached = _client_cache.get(cache_key)
        if cached is not None:
            is_closed = getattr(cached, "is_closed", None)
            if not (callable(is_closed) and is_closed()):
                _client_cache.move_to_end(cache_key)
                return cached
            _client_cache.pop(cache_key, None)

    try:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(
            api_key=api_key,
            base_url=base_url,
        )
    except Exception as e:
        logger.error(f"Failed to create DeepSeek client: {_scrub(e)}")
        return None

    evicted: Optional[Tuple[str, Any]] = None
    with _client_cache_lock:
        existing = _client_cache.get(cache_key)
        if existing is not None:
            is_closed = getattr(existing, "is_closed", None)
            if not (callable(is_closed) and is_closed()):
                _client_cache.move_to_end(cache_key)
                _close_client_best_effort("deepseek", client)
                return existing
        _client_cache[cache_key] = client
        _client_cache.move_to_end(cache_key)
        if len(_client_cache) > _MAX_CLIENT_CACHE:
            (ev_prov, _), ev_cli = _client_cache.popitem(last=False)
            evicted = (ev_prov, ev_cli)

    if evicted:
        _close_client_best_effort(evicted[0], evicted[1])
    return client


def format_ai_error(err: Any, provider: str = "deepseek") -> str:
    """Translates raw AI provider error objects into clean, scrubbed, human-readable explanations."""
    err_str = _scrub(str(err or ""))
    err_lower = err_str.lower()
    prov = (provider or "deepseek").strip().lower()
    label = "Google Gemini" if prov == "gemini" else "DeepSeek"

    if prov == "deepseek" and (
        "Insufficient Balance" in err_str
        or "insufficient_quota" in err_lower
        or "balance" in err_lower
    ):
        return "DeepSeek account balance is low. Please check or top up credits at platform.deepseek.com."
    if (
        "401" in err_str
        or "AuthenticationError" in err_str
        or "API_KEY_INVALID" in err_str
        or "invalid_api_key" in err_lower
        or "api key not valid" in err_lower
    ):
        return f"Invalid {label} API key. Please check or replace your key in Settings."
    if (
        "429" in err_str
        or "RESOURCE_EXHAUSTED" in err_str
        or "rate_limit" in err_lower
        or "quota" in err_lower
    ):
        return f"{label} rate limit reached. Retrying automatically in a moment..."
    if "403" in err_str or "PERMISSION_DENIED" in err_str:
        return f"{label} API permission denied. Ensure your API key has proper access."
    if "503" in err_str or "UNAVAILABLE" in err_str or "ServiceUnavailable" in err_str:
        return f"{label} servers are temporarily busy. Retrying automatically..."
    if "Timeout" in err_str or "timed out" in err_lower:
        return f"{label} API response timed out. Retrying automatically..."
    clean = re.sub(r"\{.*?\}", "", err_str).replace("\n", " ").strip()
    clean = _scrub(clean)
    return clean[:180] if clean else err_str[:180]


async def _fetch_image_bytes(media_url: Optional[str]) -> Optional[Tuple[bytes, str]]:
    """
    Safely downloads tweet image bytes for Gemini Multimodal Vision analysis.
    Enforces HTTPS, strict media host allowlist, DNS SSRF checks, no redirects,
    strict image MIME types, and a hard 6 MB streaming size cap.
    """
    if not media_url or not isinstance(media_url, str):
        return None
    from core.security import async_validate_external_url, ALLOWED_MEDIA_HOSTS
    try:
        safe_url = await async_validate_external_url(
            media_url,
            allowed_hosts=ALLOWED_MEDIA_HOSTS,
            require_https=True,
            resolve_dns=True,
        )
    except ValueError as ve:
        logger.debug(f"Blocked unsafe media_url in _fetch_image_bytes: {_scrub(ve)}")
        return None

    try:
        import httpx
        async with httpx.AsyncClient(timeout=4.5, follow_redirects=False) as http_client:
            async with http_client.stream("GET", safe_url) as resp:
                if resp.status_code != 200:
                    return None
                ctype = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                if ctype not in _ALLOWED_IMAGE_MIME_TYPES:
                    logger.debug(f"Rejected non-image or disallowed MIME type '{ctype}' for media_url")
                    return None
                clen_raw = resp.headers.get("content-length")
                if clen_raw:
                    try:
                        if int(clen_raw) > _MAX_IMAGE_BYTES:
                            return None
                    except ValueError:
                        pass
                buf = bytearray()
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    if not chunk:
                        continue
                    if len(buf) + len(chunk) > _MAX_IMAGE_BYTES:
                        logger.debug("Aborted media_url stream exceeding 6 MB cap.")
                        return None
                    buf.extend(chunk)
                if not buf:
                    return None
                return bytes(buf), ctype
    except Exception as e:
        logger.debug(f"Could not fetch media_url for vision analysis: {_scrub(e)}")
    return None


def _sanitize_ai_tells(text: str) -> str:
    """Removes dead-giveaway AI punctuation like em-dashes and double-hyphens."""
    if not text:
        return ""
    cleaned = text.strip()
    # Replace em-dashes and en-dashes with a natural comma or space-hyphen
    cleaned = re.sub(r"\s*[—–]\s*", ", ", cleaned)
    cleaned = re.sub(r"\s*--\s*", " - ", cleaned)
    # Strip wrapping quotes if AI wrapped the reply in quotes
    if len(cleaned) >= 2 and cleaned[0] in ('"', "'") and cleaned[-1] == cleaned[0]:
        cleaned = cleaned[1:-1].strip()
    return cleaned


def _clean_json_markdown(raw: str) -> str:
    """Strips markdown code fences and extracts the outermost JSON object or array."""
    cleaned = (raw or "").strip()
    if not cleaned:
        return ""
    if "```json" in cleaned:
        cleaned = cleaned.split("```json", 1)[1]
    elif "```" in cleaned:
        cleaned = cleaned.split("```", 1)[1]
    if "```" in cleaned:
        cleaned = cleaned.rsplit("```", 1)[0]

    obj_start = cleaned.find("{")
    arr_start = cleaned.find("[")
    if obj_start != -1 and (arr_start == -1 or obj_start < arr_start):
        end = cleaned.rfind("}")
        if end > obj_start:
            cleaned = cleaned[obj_start:end + 1]
    elif arr_start != -1:
        end = cleaned.rfind("]")
        if end > arr_start:
            cleaned = cleaned[arr_start:end + 1]

    return cleaned.strip()


async def test_ai_api(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Tests the AI credentials against Google Gemini or DeepSeek."""
    provider = get_active_provider(custom_key=custom_key, tenant_id=tenant_id)
    if provider == "deepseek":
        return await _test_deepseek_api(custom_key=custom_key, tenant_id=tenant_id)
    return await _test_gemini_api(custom_key=custom_key, tenant_id=tenant_id)


async def _test_gemini_api(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Tests Google Gemini API credentials and discovers available models."""
    api_key = _resolve_api_key("gemini", custom_key=custom_key, tenant_id=tenant_id)
    if not api_key:
        return {
            "success": False,
            "provider": "gemini",
            "error": "API key is empty or not configured",
            "hint": "Paste your free Google Gemini key from aistudio.google.com/app/apikey",
            "models": KNOWN_GEMINI_MODELS
        }

    client = get_gemini_client(custom_key=api_key, tenant_id=tenant_id)
    if not client:
        return {
            "success": False,
            "provider": "gemini",
            "error": "google-genai library not initialized",
            "hint": "Ensure 'google-genai' is installed.",
            "models": KNOWN_GEMINI_MODELS
        }

    try:
        from google.genai import types
        discovered_models: List[Dict[str, str]] = []
        try:
            pager = await asyncio.wait_for(client.aio.models.list(), timeout=8.0)
            async for m in pager:
                m_name = getattr(m, "name", "") or ""
                short_id = m_name.replace("models/", "")
                if "gemini" in short_id.lower() and not any(
                    x in short_id.lower()
                    for x in [
                        "embedding", "imagen", "veo", "aqa", "tts", "audio",
                        "image", "robotics", "computer-use", "translate", "transcribe", "live",
                    ]
                ):
                    display = getattr(m, "display_name", short_id) or short_id
                    discovered_models.append({
                        "id": short_id,
                        "name": f"{display} ({short_id})" if short_id not in display else display,
                        "description": getattr(m, "description", "Google Gemini model") or "Google Gemini model"
                    })
        except Exception as list_err:
            logger.debug(f"Model list fallback notice: {_scrub(list_err)}")

        if not discovered_models:
            for candidate in _GEMINI_FALLBACK_ORDER:
                try:
                    await asyncio.wait_for(
                        client.aio.models.generate_content(
                            model=candidate,
                            contents="ping",
                            config=types.GenerateContentConfig(max_output_tokens=5, temperature=0.0)
                        ),
                        timeout=6.0,
                    )
                    break
                except Exception as probe_err:
                    p_str = str(probe_err)
                    if "404" in p_str or "NOT_FOUND" in p_str or "503" in p_str:
                        continue
                    raise probe_err

        if discovered_models:
            discovered_models.sort(
                key=lambda x: (
                    0 if x["id"] == "gemini-2.5-flash-lite" else
                    (1 if x["id"] == "gemini-3.1-flash-lite" else
                    (2 if x["id"] == "gemini-3-flash-preview" else
                    (3 if x["id"] == "gemini-2.5-flash" else
                    (4 if "flash" in x["id"] else 5))))
                )
            )

        models_to_return = discovered_models if discovered_models else KNOWN_GEMINI_MODELS
        return {
            "success": True,
            "provider": "gemini",
            "error": None,
            "hint": f"Connected ({models_to_return[0]['id']})",
            "models": models_to_return
        }
    except Exception as e:
        err_msg = _scrub(str(e))
        logger.warning(f"Google Gemini test key error: {err_msg}")
        hint = "Invalid API key. Check your key at aistudio.google.com/app/apikey"
        if "quota" in err_msg.lower() or "429" in err_msg:
            hint = "Rate limit reached. Wait a moment and try again."
        return {
            "success": False,
            "provider": "gemini",
            "error": err_msg,
            "hint": hint,
            "models": KNOWN_GEMINI_MODELS
        }


async def _test_deepseek_api(
    custom_key: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Tests DeepSeek API credentials."""
    client = get_deepseek_client(custom_key=custom_key, tenant_id=tenant_id)
    if not client:
        return {
            "success": False,
            "provider": "deepseek",
            "error": "DeepSeek API key is not configured",
            "hint": "Paste your DeepSeek API key (sk-...) in Settings.",
            "models": KNOWN_DEEPSEEK_MODELS
        }
    try:
        await asyncio.wait_for(
            client.chat.completions.create(
                model="deepseek-chat",
                messages=[{"role": "user", "content": "ping"}],
                max_tokens=5
            ),
            timeout=8.0
        )
        return {
            "success": True,
            "provider": "deepseek",
            "error": None,
            "hint": "Connected to DeepSeek (deepseek-chat)",
            "models": KNOWN_DEEPSEEK_MODELS
        }
    except Exception as e:
        err_str = _scrub(str(e))
        logger.warning(f"DeepSeek test key error: {err_str}")
        return {
            "success": False,
            "provider": "deepseek",
            "error": err_str,
            "hint": format_ai_error(e, provider="deepseek"),
            "models": KNOWN_DEEPSEEK_MODELS
        }


def log_deepseek_usage(
    response: Any,
    tenant_id: str = "default",
    task_type: str = "general",
    model_name: str = "deepseek-chat",
) -> Optional[Dict[str, Any]]:
    """
    Safely extracts prompt_tokens, completion_tokens, prompt_cache_hit_tokens,
    and prompt_cache_miss_tokens from a DeepSeek/OpenAI completion response
    and persists it to TokenUsageLog. Never raises on telemetry errors.
    """
    if response is None:
        return None
    usage = getattr(response, "usage", None)
    if usage is None:
        return None

    try:
        prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)

        cache_hit = getattr(usage, "prompt_cache_hit_tokens", None)
        cache_miss = getattr(usage, "prompt_cache_miss_tokens", None)

        extra = getattr(usage, "model_extra", None) or {}
        if cache_hit is None and isinstance(extra, dict):
            cache_hit = extra.get("prompt_cache_hit_tokens")
        if cache_miss is None and isinstance(extra, dict):
            cache_miss = extra.get("prompt_cache_miss_tokens")

        if cache_hit is None:
            details = getattr(usage, "prompt_tokens_details", None)
            if details is not None:
                cache_hit = getattr(details, "cached_tokens", None)
                if cache_hit is None and isinstance(details, dict):
                    cache_hit = details.get("cached_tokens")

        hit_tokens = max(0, int(cache_hit or 0))
        if cache_miss is not None:
            miss_tokens = max(0, int(cache_miss or 0))
        else:
            miss_tokens = max(0, prompt_tokens - hit_tokens)

        from database import SessionLocal, record_token_usage

        db = SessionLocal()
        try:
            row = record_token_usage(
                db=db,
                tenant_id=tenant_id or "default",
                provider="deepseek",
                model=model_name or "deepseek-chat",
                task_type=task_type or "general",
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                cache_hit_tokens=hit_tokens,
                cache_miss_tokens=miss_tokens,
            )
            logger.debug(
                f"Token telemetry [{tenant_id}/{task_type}]: prompt={prompt_tokens} "
                f"(hit={hit_tokens}, miss={miss_tokens}), completion={completion_tokens}, "
                f"cost=${row.estimated_cost_usd:.6f}"
            )
            return {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "cache_hit_tokens": hit_tokens,
                "cache_miss_tokens": miss_tokens,
                "estimated_cost_usd": row.estimated_cost_usd,
            }
        finally:
            db.close()
    except Exception as e:
        logger.debug(f"Token telemetry logging skipped: {_scrub(e)}")
        return None


def log_gemini_usage(
    response: Any,
    tenant_id: str = "default",
    task_type: str = "general",
    model_name: str = "gemini-2.0-flash",
) -> Optional[Dict[str, Any]]:
    """
    Safely extracts prompt_token_count, candidates_token_count, and cached_content_token_count
    from a Google GenAI response.usage_metadata and persists it to TokenUsageLog.
    Never raises on telemetry errors.
    """
    if response is None:
        return None
    meta = getattr(response, "usage_metadata", None)
    if meta is None:
        return None

    try:
        if isinstance(meta, dict):
            prompt_tokens = max(0, int(meta.get("prompt_token_count") or 0))
            completion_tokens = max(0, int(meta.get("candidates_token_count") or 0))
            cached_tokens = max(0, int(meta.get("cached_content_token_count") or 0))
        else:
            prompt_tokens = max(0, int(getattr(meta, "prompt_token_count", 0) or 0))
            completion_tokens = max(0, int(getattr(meta, "candidates_token_count", 0) or 0))
            cached_tokens = max(0, int(getattr(meta, "cached_content_token_count", 0) or 0))

        hit_tokens = min(prompt_tokens, cached_tokens)
        miss_tokens = max(0, prompt_tokens - hit_tokens)

        from database import SessionLocal, record_token_usage

        db = SessionLocal()
        try:
            row = record_token_usage(
                db=db,
                tenant_id=tenant_id or "default",
                provider="gemini",
                model=model_name or "gemini-2.0-flash",
                task_type=task_type or "general",
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                cache_hit_tokens=hit_tokens,
                cache_miss_tokens=miss_tokens,
            )
            logger.debug(
                f"Gemini token telemetry [{tenant_id}/{task_type}]: prompt={prompt_tokens} "
                f"(hit={hit_tokens}, miss={miss_tokens}), completion={completion_tokens}, "
                f"cost=${row.estimated_cost_usd:.6f}"
            )
            return {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "cache_hit_tokens": hit_tokens,
                "cache_miss_tokens": miss_tokens,
                "estimated_cost_usd": row.estimated_cost_usd,
            }
        finally:
            db.close()
    except Exception as e:
        logger.debug(f"Gemini token telemetry logging skipped: {_scrub(e)}")
        return None


async def async_log_ai_usage(
    response: Any = None,
    provider: str = "deepseek",
    tenant_id: str = "default",
    task_type: str = "general",
    model_name: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Non-blocking async wrapper that offloads AI token usage DB persistence to a worker thread.
    Accepts either (response, provider=...) or (provider, response, ...).
    """
    if isinstance(response, str) and response.strip().lower() in ("deepseek", "gemini") and not isinstance(provider, str):
        response, provider = provider, response

    prov = (provider or "deepseek").strip().lower()
    if prov == "gemini":
        return await asyncio.to_thread(
            log_gemini_usage,
            response,
            tenant_id or "default",
            task_type or "general",
            model_name or "gemini-2.0-flash",
        )
    return await asyncio.to_thread(
        log_deepseek_usage,
        response,
        tenant_id or "default",
        task_type or "general",
        model_name or "deepseek-chat",
    )


def check_tenant_token_budget(tenant_id: str = "default") -> Tuple[bool, int, int]:
    """
    Checks whether a tenant is within their daily AI token budget.
    Returns (allowed, used_today, daily_cap).
    Handles DB failures conservatively: grants a tiny transient grace window at trial cap,
    then fails closed on repeated DB errors so unbilled runaway usage cannot occur.
    """
    eff_tid = (tenant_id or "default").strip() or "default"
    try:
        from database import SessionLocal, get_agent_config, get_tenant_daily_tokens, get_platform_settings

        db = SessionLocal()
        try:
            cfg = get_agent_config(db, tenant_id=eff_tid)
            ps = get_platform_settings(db)
            plan_cap: Optional[int] = None
            try:
                from services.plans import get_plan
                tier = getattr(cfg, "plan_tier", None)
                if tier:
                    plan_cap = int(get_plan(tier).get("daily_token_cap") or 0) or None
            except Exception:
                plan_cap = None

            raw_cap = getattr(cfg, "daily_token_cap", None)
            if raw_cap is None:
                raw_cap = plan_cap or getattr(ps, "default_daily_token_cap", None) or _BUDGET_GRACE_CAP
            daily_cap = max(0, int(raw_cap))
            used_today = int(get_tenant_daily_tokens(db, tenant_id=eff_tid) or 0)

            with _budget_db_lock:
                _budget_db_failures.pop(eff_tid, None)

            return (used_today < daily_cap), used_today, daily_cap
        finally:
            db.close()
    except Exception as e:
        now = time.monotonic()
        with _budget_db_lock:
            prev_count, first_ts = _budget_db_failures.get(eff_tid, (0, now))
            if (now - first_ts) > _BUDGET_GRACE_WINDOW_SECONDS:
                prev_count = 0
                first_ts = now
            new_count = prev_count + 1
            _budget_db_failures[eff_tid] = (new_count, first_ts)
            _budget_db_failures.move_to_end(eff_tid)
            while len(_budget_db_failures) > 256:
                _budget_db_failures.popitem(last=False)

        safe_err = _scrub(e)
        if new_count <= _BUDGET_GRACE_LIMIT:
            logger.warning(
                f"Token budget DB check error for '{eff_tid}' (grace {new_count}/{_BUDGET_GRACE_LIMIT}): {safe_err}"
            )
            return True, 0, _BUDGET_GRACE_CAP

        logger.error(
            f"Repeated token budget DB failures for '{eff_tid}' ({new_count}); failing closed: {safe_err}"
        )
        return False, 0, 0


async def async_check_tenant_token_budget(tenant_id: str = "default") -> Tuple[bool, int, int]:
    """Non-blocking async wrapper for check_tenant_token_budget using asyncio.to_thread."""
    return await asyncio.to_thread(check_tenant_token_budget, tenant_id)


def check_agent_token_budget(
    tenant_id: str = "default",
    agent_name: str = "scout",
    max_tokens_daily: Optional[int] = None,
) -> Tuple[bool, int, int]:
    """
    Checks tenant-wide daily AI token budget AND optional per-agent `max_tokens_daily` budget.
    Returns (allowed, used_today, cap).
    """
    eff_tid = (tenant_id or "default").strip() or "default"
    allowed, tenant_used, tenant_cap = check_tenant_token_budget(eff_tid)
    if not allowed:
        return False, tenant_used, tenant_cap

    if max_tokens_daily is None:
        return True, tenant_used, tenant_cap

    try:
        agent_cap = int(max_tokens_daily)
    except Exception:
        return True, tenant_used, tenant_cap

    if agent_cap <= 0:
        return True, tenant_used, tenant_cap

    try:
        from datetime import datetime
        from sqlalchemy import func
        from database import SessionLocal
        from models import TokenUsageLog

        today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
        task_label = f"agent:{agent_name}"
        db = SessionLocal()
        try:
            agent_used = (
                db.query(
                    func.coalesce(
                        func.sum(TokenUsageLog.prompt_tokens + TokenUsageLog.completion_tokens),
                        0,
                    )
                )
                .filter(
                    TokenUsageLog.tenant_id == eff_tid,
                    TokenUsageLog.task_type == task_label,
                    TokenUsageLog.timestamp >= today_start,
                )
                .scalar()
            )
            used_val = int(agent_used or 0)
            return (used_val < agent_cap), used_val, agent_cap
        finally:
            db.close()
    except Exception as e:
        logger.debug(f"Agent token budget check notice ({eff_tid}/{agent_name}): {_scrub(e)}")
        return True, 0, agent_cap


async def async_check_agent_token_budget(
    tenant_id: str = "default",
    agent_name: str = "scout",
    max_tokens_daily: Optional[int] = None,
) -> Tuple[bool, int, int]:
    """Non-blocking async wrapper for check_agent_token_budget using asyncio.to_thread."""
    return await asyncio.to_thread(check_agent_token_budget, tenant_id, agent_name, max_tokens_daily)
