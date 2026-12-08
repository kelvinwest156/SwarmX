"""
FastAPI Router for Swarm Specialist Agents, Custom 5-Field Cron Schedules, and Shared Knowledge Repo.
All endpoints are strictly tenant-isolated via `get_current_tenant` / `require_active_tenant_config`.
"""

from typing import List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from core.dependencies import get_current_tenant, require_active_tenant_config
from core.cron_utils import CRON_PRESETS, validate_and_preview_cron
from database import (
    get_db,
    get_swarm_agents_with_metrics,
    update_swarm_agent,
    serialize_swarm_agent,
    list_knowledge_entries,
    create_knowledge_entry,
    update_knowledge_entry,
    delete_knowledge_entry,
    serialize_knowledge_entry,
)
from models import (
    AgentConfig,
    AgentWorkerResponse,
    AgentWorkerUpdatePayload,
    CronPreviewRequest,
    CronPreviewResponse,
    KnowledgeEntryCreate,
    KnowledgeEntryUpdate,
    KnowledgeEntryResponse,
)
from services.swarm_agents import run_swarm_agent

router = APIRouter(prefix="/api/swarm", tags=["Swarm"])


@router.get("/agents")
def list_swarm_agents(
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    agents = get_swarm_agents_with_metrics(db, tenant_id=tenant_id)
    return {
        "agents": agents,
        "presets": CRON_PRESETS,
    }


@router.patch("/agents/{agent_name}", response_model=AgentWorkerResponse)
def patch_swarm_agent(
    agent_name: str,
    payload: AgentWorkerUpdatePayload,
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    try:
        row = update_swarm_agent(
            db,
            tenant_id=tenant_id,
            agent_name=agent_name,
            is_enabled=payload.is_enabled,
            cron_expr=payload.cron_expr,
            timezone_name=payload.timezone,
            settings_patch=payload.settings,
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    return serialize_swarm_agent(row)


@router.post("/agents/{agent_name}/run")
async def trigger_swarm_agent_now(
    agent_name: str,
    tenant_cfg: Tuple[str, AgentConfig] = Depends(require_active_tenant_config),
):
    tenant_id, _ = tenant_cfg
    try:
        result = await run_swarm_agent(tenant_id=tenant_id, agent_name=agent_name, manual=True)
        return result
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))


@router.post("/cron/preview", response_model=CronPreviewResponse)
def preview_cron_schedule(
    payload: CronPreviewRequest,
    _tenant_id: str = Depends(get_current_tenant),
):
    try:
        return validate_and_preview_cron(payload.cron_expr, payload.timezone)
    except ValueError as ve:
        return {
            "valid": False,
            "error": str(ve),
            "human_description": "",
            "timezone": payload.timezone or "UTC",
            "min_interval_minutes": 15,
            "next_runs": [],
        }


@router.get("/knowledge", response_model=List[KnowledgeEntryResponse])
def get_knowledge_repo(
    limit: int = Query(50, ge=1, le=100),
    include_used: bool = Query(True),
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    return list_knowledge_entries(db, tenant_id=tenant_id, limit=limit, include_used=include_used)


@router.post("/knowledge", response_model=KnowledgeEntryResponse)
def add_knowledge_note(
    payload: KnowledgeEntryCreate,
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    entry = create_knowledge_entry(
        db,
        tenant_id=tenant_id,
        topic=payload.topic,
        summary=payload.summary,
        key_facts=payload.key_facts,
        source_agent="manual",
        source_url=payload.source_url,
        suggested_query=payload.suggested_query,
        relevance_score=payload.relevance_score,
        is_pinned=payload.is_pinned,
        ttl_hours=0 if payload.is_pinned else 168,
    )
    return serialize_knowledge_entry(entry)


@router.patch("/knowledge/{entry_id}", response_model=KnowledgeEntryResponse)
def edit_knowledge_note(
    entry_id: int,
    payload: KnowledgeEntryUpdate,
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    entry = update_knowledge_entry(
        db,
        tenant_id=tenant_id,
        entry_id=entry_id,
        topic=payload.topic,
        summary=payload.summary,
        key_facts=payload.key_facts,
        is_pinned=payload.is_pinned,
        used_by_postman=payload.used_by_postman,
    )
    if not entry:
        raise HTTPException(status_code=404, detail="Knowledge Repo note not found.")
    return serialize_knowledge_entry(entry)


@router.delete("/knowledge/{entry_id}")
def remove_knowledge_note(
    entry_id: int,
    tenant_id: str = Depends(get_current_tenant),
    db: Session = Depends(get_db),
):
    deleted = delete_knowledge_entry(db, tenant_id=tenant_id, entry_id=entry_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Knowledge Repo note not found.")
    return {"status": "deleted", "id": entry_id}
