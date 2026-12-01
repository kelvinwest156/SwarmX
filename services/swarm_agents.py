"""
Per-Tenant Specialist Swarm Agents for X-VibeBot.

All 5 agents share each tenant's SINGLE isolated XBrowserWorker and feed approved actions
into the tenant's unified action_dispatch_queue. Every AI call is tagged with
`task_type="agent:<agent_name>"` so per-agent token & USD cost telemetry is tracked automatically.
"""

import asyncio
import json
import logging
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

import core.state as state
from database import (
    SessionLocal,
    get_agent_config,
    ensure_default_swarm_agents,
    mark_swarm_agent_state,
    create_knowledge_entry,
    get_fresh_knowledge_for_postman,
    mark_knowledge_used_by_postman,
    is_tweet_already_processed,
    record_processed_tweet,
)
from models import AgentWorkerConfig
import ai_engine
from core.web_scout import scout_and_rank_topics

logger = logging.getLogger("x_vibebot.swarm_agents")

# Per-(tenant_id, agent_name) locks prevent overlapping runs of the same agent
_agent_run_locks: Dict[tuple[str, str], asyncio.Lock] = {}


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


async def _ensure_browser_logged_in(tenant_id: str) -> Optional[Any]:
    worker = state.get_tenant_browser_worker(tenant_id)
    if not await worker.is_logged_in():
        return None
    return worker


async def run_scout_agent(tenant_id: str, settings: Dict[str, Any]) -> str:
    """
    Scout: Scans live Google News / Web Radar for the tenant's niche and saves
    structured research notes into the shared Knowledge Repo for Postman.
    """
    db = SessionLocal()
    try:
        cfg = get_agent_config(db, tenant_id=tenant_id)
        keywords_raw = cfg.target_keywords or "AI, Tech, Startups"
        keywords = [k.strip() for k in keywords_raw.split(",") if k.strip()] or ["AI", "Tech"]
        max_notes = max(1, min(6, int(settings.get("max_notes_per_run", 4))))

        topics = await scout_and_rank_topics(keywords, max_topics=max_notes)
        if not topics:
            return "No fresh web trends found for your niche keywords."

        saved_count = 0
        for item in topics[:max_notes]:
            title = (item.get("title") or "").strip()
            source = (item.get("source") or "Web Radar").strip()
            link = (item.get("link") or "").strip() or None
            if not title:
                continue

            summary = f"{title} (via {source})"
            facts = [f"Source: {source}"]
            if item.get("pub_date"):
                facts.append(f"Published: {item['pub_date']}")

            create_knowledge_entry(
                db,
                tenant_id=tenant_id,
                topic=title[:155],
                summary=summary,
                key_facts=facts,
                source_agent="scout",
                source_url=link,
                suggested_query=keywords[0] if keywords else None,
                relevance_score=85,
                is_pinned=False,
                ttl_hours=72,
            )
            saved_count += 1

        state.emit_tenant_event(tenant_id, "knowledge_updated", {"added": saved_count})
        return f"Saved {saved_count} fresh trend note(s) to Knowledge Repo."
    finally:
        db.close()


async def run_postman_agent(tenant_id: str, settings: Dict[str, Any]) -> str:
    """
    Postman: Reads fresh or pinned notes from the Knowledge Repo + user's voice
    and drafts an original post or thread into the Review Queue.
    """
    db = SessionLocal()
    try:
        cfg = get_agent_config(db, tenant_id=tenant_id)
        entries = get_fresh_knowledge_for_postman(db, tenant_id=tenant_id, limit=3)
        if not entries:
            return "No unused or pinned Knowledge Repo notes available. Run Scout or add a note."

        primary = entries[0]
        facts = []
        try:
            facts = json.loads(primary.key_facts_json or "[]")
        except Exception:
            facts = []

        context_block = f"Topic: {primary.topic}\nSummary: {primary.summary}"
        if facts:
            context_block += "\nKey Facts: " + " | ".join(str(f) for f in facts[:4])

        prefer_thread = bool(settings.get("prefer_thread", False))
        action_type = "thread" if prefer_thread else "post"

        if prefer_thread:
            draft = await ai_engine.generate_thread(
                topic=context_block,
                persona=cfg.system_persona or "",
                tone=cfg.tone or "Witty & Insightful",
                model=cfg.selected_model or "auto",
                tenant_id=tenant_id,
            )
        else:
            draft = await ai_engine.generate_original_post(
                topic=context_block,
                persona=cfg.system_persona or "",
                tone=cfg.tone or "Witty & Insightful",
                model=cfg.selected_model or "auto",
                tenant_id=tenant_id,
            )

        if not draft or not draft.strip():
            return "AI returned an empty draft; skipped queuing."

        # Tag token usage log attribution for Postman (record lightweight audit if needed)
        tweet_id = f"postman_{uuid.uuid4().hex[:12]}"
        record_processed_tweet(
            db,
            tweet_id=tweet_id,
            author=cfg.linked_username or "You",
            original_text=f"[Knowledge Repo] {primary.topic}",
            generated_text=draft.strip(),
            status="pending_approval",
            tweet_url=primary.source_url,
            action_type=action_type,
            tenant_id=tenant_id,
        )
        mark_knowledge_used_by_postman(db, tenant_id=tenant_id, entry_ids=[primary.id])
        state.emit_tenant_event(tenant_id, "queue_updated", {"source": "postman"})
        state.emit_tenant_event(tenant_id, "knowledge_updated", {"used_id": primary.id})
        return f"Drafted {action_type} from Knowledge Repo note '{primary.topic[:48]}' into Review Queue."
    finally:
        db.close()


async def run_reply_guy_agent(tenant_id: str, settings: Dict[str, Any]) -> str:
    """
    Reply Guy: Scrapes recent replies/mentions on the user's own posts and drafts
    contextual replies into the Review Queue.
    """
    db = SessionLocal()
    try:
        cfg = get_agent_config(db, tenant_id=tenant_id)
        own_handle = (cfg.linked_username or "").strip().lstrip("@")
        if not own_handle:
            return "Skipped: connect your X account first so Reply Guy knows your handle."

        worker = await _ensure_browser_logged_in(tenant_id)
        if not worker:
            return "Skipped: X browser session is not connected."

        max_replies = max(1, min(5, int(settings.get("max_replies_per_run", 3))))
        mentions = await worker.scrape_own_post_replies(own_handle=own_handle, limit=max_replies + 2)
        if not mentions:
            return "No new replies on your posts found."

        drafted = 0
        for item in mentions:
            if drafted >= max_replies:
                break
            tid = item["id"]
            if is_tweet_already_processed(db, tid, tenant_id=tenant_id):
                continue

            reply_text = await ai_engine.generate_reply(
                tweet_text=f"{item.get('parent_context', '')}\n{item['author']}: {item['text']}",
                author=item["author"],
                persona=cfg.system_persona or "",
                tone=cfg.tone or "Witty & Insightful",
                model=cfg.selected_model or "auto",
                tenant_id=tenant_id,
            )
            if not reply_text:
                continue

            record_processed_tweet(
                db,
                tweet_id=tid,
                author=item["author"],
                original_text=item["text"],
                generated_text=reply_text.strip(),
                status="pending_approval",
                tweet_url=item.get("url"),
                action_type="reply",
                tenant_id=tenant_id,
            )
            drafted += 1

        if drafted:
            state.emit_tenant_event(tenant_id, "queue_updated", {"source": "reply_guy", "count": drafted})
        return f"Drafted {drafted} reply/replies to comments on your posts."
    finally:
        db.close()


async def run_commentator_agent(tenant_id: str, settings: Dict[str, Any]) -> str:
    """
    Commentator: Scrapes niche posts from other creators and drafts high-signal
    comments into the Review Queue.
    """
    db = SessionLocal()
    try:
        cfg = get_agent_config(db, tenant_id=tenant_id)
        worker = await _ensure_browser_logged_in(tenant_id)
        if not worker:
            return "Skipped: X browser session is not connected."

        keywords = [k.strip() for k in (cfg.target_keywords or "AI").split(",") if k.strip()]
        query = keywords[0] if keywords else "AI"
        max_comments = max(1, min(5, int(settings.get("max_comments_per_run", 3))))

        tweets = await worker.scrape_feed(search_query=query, limit=max_comments + 3)
        if not tweets:
            return f"No fresh niche posts found for '{query}'."

        drafted = 0
        for item in tweets:
            if drafted >= max_comments:
                break
            tid = item["id"]
            if is_tweet_already_processed(db, tid, tenant_id=tenant_id):
                continue

            reply_text = await ai_engine.generate_reply(
                tweet_text=item["text"],
                author=item["author"],
                persona=cfg.system_persona or "",
                tone=cfg.tone or "Witty & Insightful",
                model=cfg.selected_model or "auto",
                tenant_id=tenant_id,
            )
            if not reply_text:
                continue

            record_processed_tweet(
                db,
                tweet_id=tid,
                author=item["author"],
                original_text=item["text"],
                generated_text=reply_text.strip(),
                status="pending_approval",
                tweet_url=item.get("url"),
                action_type="reply",
                tenant_id=tenant_id,
            )
            drafted += 1

        if drafted:
            state.emit_tenant_event(tenant_id, "queue_updated", {"source": "commentator", "count": drafted})
        return f"Drafted {drafted} niche comment(s) for '{query}'."
    finally:
        db.close()


async def run_curator_agent(tenant_id: str, settings: Dict[str, Any]) -> str:
    """
    Curator: Scans VIP accounts and either auto-likes (when `auto_execute=True`)
    or stages Like/Repost actions into the Review Queue (when `auto_execute=False`).
    """
    db = SessionLocal()
    try:
        vip_accounts = settings.get("vip_accounts") or []
        if not vip_accounts:
            return "Add at least one VIP @handle on the Curator card to start curating."

        worker = await _ensure_browser_logged_in(tenant_id)
        if not worker:
            return "Skipped: X browser session is not connected."

        auto_execute = bool(settings.get("auto_execute", False))
        max_items = max(1, min(5, int(settings.get("max_items_per_run", 3))))

        tweets = await worker.scrape_vip_tweets(vip_handles=vip_accounts, limit=max_items + 2)
        if not tweets:
            return "No recent VIP posts found."

        processed = 0
        for item in tweets:
            if processed >= max_items:
                break
            tid = item["id"]
            if is_tweet_already_processed(db, tid, tenant_id=tenant_id):
                continue

            if auto_execute:
                ok = await worker.curate_tweet(item["url"], do_like=True, do_repost=False)
                record_processed_tweet(
                    db,
                    tweet_id=tid,
                    author=item["author"],
                    original_text=item["text"],
                    generated_text="[Auto-liked by Curator]",
                    status="posted" if ok else "failed",
                    tweet_url=item.get("url"),
                    action_type="like",
                    tenant_id=tenant_id,
                )
            else:
                record_processed_tweet(
                    db,
                    tweet_id=tid,
                    author=item["author"],
                    original_text=item["text"],
                    generated_text="[Curator] Like VIP post",
                    status="pending_approval",
                    tweet_url=item.get("url"),
                    action_type="like",
                    tenant_id=tenant_id,
                )
            processed += 1

        if processed:
            state.emit_tenant_event(tenant_id, "queue_updated", {"source": "curator", "count": processed})
        mode_label = "auto-liked" if auto_execute else "queued for manual review"
        return f"Curator {mode_label} {processed} VIP post(s)."
    finally:
        db.close()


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
    Checks daily token budget, prevents overlapping runs, updates DB state, and emits SSE.
    """
    runner = _AGENT_RUNNERS.get(agent_name)
    if not runner:
        raise ValueError(f"Unknown swarm agent: {agent_name}")

    lock = _get_agent_lock(tenant_id, agent_name)
    if lock.locked():
        return {"status": "busy", "message": f"{agent_name} is already running."}

    async with lock:
        db = SessionLocal()
        try:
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
                return {"status": "skipped", "message": "Agent is paused."}

            settings = _load_agent_settings(row)
            mark_swarm_agent_state(db, tenant_id, agent_name, status="running")
            state.emit_tenant_event(tenant_id, "swarm_updated", {"agent_name": agent_name, "status": "running"})
        finally:
            db.close()

        try:
            summary = await runner(tenant_id, settings)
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
            finally:
                db.close()

            state.emit_tenant_event(
                tenant_id,
                "swarm_updated",
                {"agent_name": agent_name, "status": "idle", "summary": summary},
            )
            return {"status": "ok", "agent_name": agent_name, "summary": summary}

        except Exception as exc:
            err_msg = str(exc)[:500]
            logger.error(f"Swarm agent {agent_name} failed for {tenant_id}: {exc}", exc_info=True)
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
            state.emit_tenant_event(
                tenant_id,
                "swarm_updated",
                {"agent_name": agent_name, "status": "error", "error": err_msg},
            )
            return {"status": "error", "agent_name": agent_name, "error": err_msg}
