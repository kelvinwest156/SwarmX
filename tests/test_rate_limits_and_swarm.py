"""
Verification tests for AI rate-limit governing, native Gemini batching,
multi-tenant Swarm bot execution & cron jitter, and ETag/HTTP 429 fixes.
"""

import asyncio
import importlib
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)


@pytest.fixture(scope="module")
def isolated_env():
    """Creates a dedicated SQLite DB for tests without touching live workspace DB."""
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    db_url = f"sqlite:///{tmp.name}"
    os.environ["DATABASE_URL"] = db_url
    os.environ["AUTH_SECRET_KEY"] = "test-secret-key-at-least-32-chars-long"
    os.environ["AI_MIN_INTERVAL_GEMINI_SEC"] = "0.02"
    os.environ["AI_MIN_INTERVAL_DEEPSEEK_SEC"] = "0.01"

    import database
    database.init_db()
    yield database

    try:
        database.engine.dispose()
    except Exception:
        pass
    try:
        os.unlink(tmp.name)
    except Exception:
        pass


def test_ai_governor_cooldown_failover_and_singleflight(isolated_env):
    import services.ai_client as ai_client
    import services.ai_evaluator as ai_evaluator

    ai_client.clear_ai_governor_state()

    # 1. Verify Google QuotaFailure / RetryInfo classification & FreeTier pacing detection
    daily_err = (
        '429 RESOURCE_EXHAUSTED {"error":{"status":"RESOURCE_EXHAUSTED","details":['
        '{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]},'
        '{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"34s"}]}}'
    )
    q_daily = ai_client.classify_ai_quota_error(daily_err)
    assert q_daily["is_daily"] is True
    assert q_daily["is_free_tier"] is True
    assert q_daily["retry_after"] == 34.0

    rpm_err = (
        '429 RESOURCE_EXHAUSTED: GenerateRequestsPerMinutePerProject. Please retry in 16s.'
    )
    q_rpm = ai_client.classify_ai_quota_error(rpm_err)
    assert q_rpm["is_daily"] is False
    assert q_rpm["retry_after"] == 16.0

    with patch.dict(
        os.environ,
        {
            "AI_PROVIDER": "gemini",
            "GEMINI_API_KEY": "AIzaTestKeyForGemini1234567890",
            "DEEPSEEK_API_KEY": "sk-testdeepseekkey1234567890",
        },
        clear=False,
    ):
        gemini_calls = []
        deepseek_calls = []

        async def _gem_generate(**kwargs):
            gemini_calls.append(kwargs.get("model"))
            raise RuntimeError(daily_err)

        async def _ds_create(**kwargs):
            deepseek_calls.append(kwargs.get("model"))
            payload = {
                "results": [
                    {
                        "id": "t1",
                        "action": "reply",
                        "text": "Solid point on distributed queues.",
                        "should_like": True,
                        "urgency_score": 8,
                        "reasoning": "High relevance",
                    },
                    {
                        "id": "t2",
                        "action": "skip",
                        "reasoning": "Too generic",
                    },
                ]
            }
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))],
                usage=SimpleNamespace(prompt_tokens=120, completion_tokens=45),
            )

        fake_gem_client = SimpleNamespace(
            aio=SimpleNamespace(models=SimpleNamespace(generate_content=AsyncMock(side_effect=_gem_generate)))
        )
        fake_ds_client = SimpleNamespace(
            chat=SimpleNamespace(completions=SimpleNamespace(create=AsyncMock(side_effect=_ds_create)))
        )

        async def _run():
            with patch.object(ai_evaluator, "get_gemini_client", return_value=fake_gem_client), patch.object(
                ai_evaluator, "get_deepseek_client", return_value=fake_ds_client
            ), patch.object(ai_client, "get_gemini_client", return_value=fake_gem_client), patch.object(
                ai_client, "get_deepseek_client", return_value=fake_ds_client
            ):
                tweets = [
                    {"tweet_id": "t1", "author": "alice", "text": "Queue backpressure matters!"},
                    {"tweet_id": "t2", "author": "bob", "text": "gm"},
                ]
                res = await ai_evaluator.evaluate_tweets_batch(
                    tweets=tweets,
                    tenant_id="tenant_gov_1",
                    task_type="agent:commentator",
                )
                assert res["t1"]["should_reply"] is True
                assert res["t2"]["should_reply"] is False
                # Tries 2 distinct per-model Flash-Lite buckets (each once, zero retries on RPD limit), then fails over to DeepSeek
                assert gemini_calls == ["gemini-2.5-flash-lite", "gemini-3.1-flash-lite"]
                assert len(deepseek_calls) == 1

                # FreeTier adaptive pacing (~4.2s) is now active on that Gemini key fingerprint
                gem_fp = ai_client._key_fingerprint("gemini", tenant_id="tenant_gov_1")
                assert ai_client.get_effective_min_interval("gemini", fp=gem_fp, honor_env_override=False) >= 4.2

                # Because 2 distinct Gemini models hit 429, get_best_available_model routes straight to DeepSeek
                prov, _ = ai_client.get_best_available_model(tenant_id="tenant_gov_1")
                assert prov == "deepseek"

                # Test per-model isolation on a second key: PerDay on 1st model succeeds on 2nd model without touching DeepSeek
                ai_client.clear_ai_governor_state()
                isolated_calls = []

                async def _gem_second_model_ok(**kwargs):
                    m = kwargs.get("model")
                    isolated_calls.append(m)
                    if m == "gemini-2.5-flash-lite":
                        raise RuntimeError(daily_err)
                    payload = {
                        "results": [
                            {
                                "id": "t1",
                                "action": "reply",
                                "text": "Model bucket #2 handled this cleanly!",
                                "should_like": True,
                                "urgency_score": 8,
                                "reasoning": "Clean bucket",
                            }
                        ]
                    }
                    return SimpleNamespace(
                        text=json.dumps(payload),
                        usage_metadata=SimpleNamespace(prompt_token_count=90, candidates_token_count=30, cached_content_token_count=0),
                    )

                iso_client = SimpleNamespace(
                    aio=SimpleNamespace(models=SimpleNamespace(generate_content=AsyncMock(side_effect=_gem_second_model_ok)))
                )
                with patch.object(ai_evaluator, "get_gemini_client", return_value=iso_client), patch.object(
                    ai_client, "get_gemini_client", return_value=iso_client
                ):
                    res2 = await ai_evaluator.evaluate_tweets_batch(
                        tweets=[{"tweet_id": "t1", "author": "alice", "text": "Quota isolation check"}],
                        custom_key="AIzaPerModelIsolationTestKey9999",
                        tenant_id="tenant_gov_2",
                    )
                    assert res2["t1"]["should_reply"] is True
                    assert isolated_calls == ["gemini-2.5-flash-lite", "gemini-3.1-flash-lite"]
                    # Next call on same key skips exhausted gemini-2.5-flash-lite automatically!
                    healthy = ai_client.get_healthy_gemini_models(
                        None, custom_key="AIzaPerModelIsolationTestKey9999", tenant_id="tenant_gov_2"
                    )
                    assert "gemini-2.5-flash-lite" not in healthy
                    assert "gemini-3.1-flash-lite" in healthy

                # Verify singleflight coalesces 5 concurrent calls into 1 execution
                sf_counter = 0

                async def _work():
                    nonlocal sf_counter
                    sf_counter += 1
                    await asyncio.sleep(0.03)
                    return {"ok": True, "count": sf_counter}

                sf_results = await asyncio.gather(
                    *(ai_client.run_singleflight("sf_test_key", _work) for _ in range(5))
                )
                assert sf_counter == 1
                assert all(r["ok"] is True for r in sf_results)

        asyncio.run(_run())


def test_native_gemini_batch_evaluation_single_call(isolated_env):
    import services.ai_client as ai_client
    import services.ai_evaluator as ai_evaluator

    ai_client.clear_ai_governor_state()

    with patch.dict(
        os.environ,
        {
            "AI_PROVIDER": "gemini",
            "GEMINI_API_KEY": "AIzaNativeGeminiBatchTestKey1234",
            "DEEPSEEK_API_KEY": "",
        },
        clear=False,
    ):
        gem_calls = []

        async def _gem_batch(**kwargs):
            gem_calls.append(kwargs.get("model"))
            payload = {
                "results": [
                    {
                        "id": f"tw_{i}",
                        "action": "reply",
                        "text": f"Thoughtful insight #{i} about scaling AI systems.",
                        "should_like": i % 2 == 0,
                        "urgency_score": 7,
                        "reasoning": "On-topic",
                    }
                    for i in range(1, 7)
                ]
            }
            return SimpleNamespace(
                text=json.dumps(payload),
                usage_metadata=SimpleNamespace(
                    prompt_token_count=300,
                    candidates_token_count=180,
                    cached_content_token_count=0,
                ),
            )

        fake_gem_client = SimpleNamespace(
            aio=SimpleNamespace(models=SimpleNamespace(generate_content=AsyncMock(side_effect=_gem_batch)))
        )

        async def _run():
            with patch.object(ai_evaluator, "get_gemini_client", return_value=fake_gem_client), patch.object(
                ai_client, "get_gemini_client", return_value=fake_gem_client
            ), patch.object(ai_evaluator, "get_deepseek_client", return_value=None), patch.object(
                ai_client, "get_deepseek_client", return_value=None
            ):
                tweets = [
                    {"tweet_id": f"tw_{i}", "author": f"user_{i}", "text": f"Post about infra #{i}"}
                    for i in range(1, 7)
                ]
                res = await ai_evaluator.evaluate_tweets_batch(
                    tweets=tweets,
                    tenant_id="tenant_gem_batch",
                    task_type="agent:commentator",
                )
                assert len(gem_calls) == 1  # 6 tweets evaluated in 1 Gemini API call!
                assert len(res) == 6
                for i in range(1, 7):
                    assert res[f"tw_{i}"]["should_reply"] is True

        asyncio.run(_run())


def test_all_5_swarm_bots_multi_tenant_and_cron_jitter(isolated_env):
    import core.state as state
    import database as db_mod
    import services.swarm_agents as swarm_agents
    import ai_engine

    tenants = ["tenant_alpha", "tenant_beta"]
    db = db_mod.SessionLocal()
    try:
        for tid in tenants:
            cfg = db_mod.get_agent_config(db, tenant_id=tid)
            cfg.linked_username = f"@{tid}_owner"
            cfg.search_query = "AI engineering"
            cfg.smart_query_enabled = False
            cfg.plan_tier = "pro"
            cfg.subscription_status = "active"
            cfg.is_suspended = False
            cfg.active_hours_start = 0
            cfg.active_hours_end = 0  # 24/7 for test deterministic hours
            db.commit()

            rows = db_mod.ensure_default_swarm_agents(db, tid)
            assert len(rows) == 5
            for r in rows:
                r.is_enabled = True
                if r.agent_name == "curator":
                    r.settings_json = json.dumps({"vip_accounts": ["naval", "sama"], "auto_execute": True, "max_items_per_run": 2})
            db.commit()
    finally:
        db.close()

    # Verify cron jitter prevents identical next_run_at timestamps across tenants
    db = db_mod.SessionLocal()
    try:
        alpha_comm = next(r for r in db_mod.ensure_default_swarm_agents(db, "tenant_alpha") if r.agent_name == "commentator")
        beta_comm = next(r for r in db_mod.ensure_default_swarm_agents(db, "tenant_beta") if r.agent_name == "commentator")
        # Both had default cron */45 * * * *; with per-tenant jitter they differ cleanly
        db_mod.mark_swarm_agent_state(db, "tenant_alpha", "commentator", status="idle", increment_run=True)
        db_mod.mark_swarm_agent_state(db, "tenant_beta", "commentator", status="idle", increment_run=True)
        db.refresh(alpha_comm)
        db.refresh(beta_comm)
        assert alpha_comm.next_run_at != beta_comm.next_run_at
    finally:
        db.close()

    class FakeWorker:
        def __init__(self, tid: str):
            self.tenant_id = tid
            self.logged_in_username = f"@{tid}_owner"
            self.profile_dir = tempfile.gettempdir()
            self.cookies_backup_path = os.path.join(tempfile.gettempdir(), f"nonexistent_{tid}.json")
            self.last_error = None

        async def check_login_status(self, verify_live: bool = False):
            return True

        async def scrape_own_post_replies(self, own_handle: str, limit: int = 6):
            return [
                {
                    "id": f"rg_{self.tenant_id}_1",
                    "tweet_id": f"rg_{self.tenant_id}_1",
                    "author": "@fan_user",
                    "text": "How did you solve worker concurrency?",
                    "url": f"https://x.com/fan_user/status/rg_{self.tenant_id}_1",
                    "parent_context": f"Reply to @{own_handle}",
                }
            ]

        async def scrape_feed(self, search_query: str = "AI", limit: int = 8):
            return [
                {
                    "tweet_id": f"cm_{self.tenant_id}_1",
                    "author": "builder_x",
                    "text": "Distributed rate limiters save production services when traffic spikes unexpectedly.",
                    "url": f"https://x.com/builder_x/status/cm_{self.tenant_id}_1",
                    "metrics": "42 likes · 5 replies",
                    "engagement_score": 52,
                }
            ]

        async def scrape_vip_tweets(self, vip_handles, limit: int = 6):
            return [
                {
                    "id": f"vip_{self.tenant_id}_1",
                    "tweet_id": f"vip_{self.tenant_id}_1",
                    "author": "@naval",
                    "text": "Leverage comes from code and media working while you sleep.",
                    "url": f"https://x.com/naval/status/vip_{self.tenant_id}_1",
                }
            ]

        async def curate_tweet(self, url: str, do_like: bool = True, do_repost: bool = False, quote_text=None):
            return True

    fake_workers = {tid: FakeWorker(tid) for tid in tenants}

    async def _mock_scout(**kwargs):
        return [
            {
                "title": f"Agents Scale Better With Pacing ({kwargs.get('tenant_id')})",
                "source": "TechWire",
                "url": "https://news.google.com/articles/demo-story-1",
                "hook_summary": "Why jittered cron queues prevent thundering herds.",
                "suggested_query": "AI agent scaling",
                "relevance_score": 9,
            }
        ]

    async def _mock_generate_orig(**kwargs):
        return {
            "success": True,
            "action_type": "post",
            "text": "Stop running cron bots at :00 without jitter. Spread tenant schedules and batch your LLM calls.",
            "variants_json": None,
            "urgency_score": 8,
            "topic_summary": "Cron jitter and batching",
        }

    async def _mock_eval_batch(tweets, **kwargs):
        out = {}
        for t in tweets:
            tid = str(t.get("tweet_id") or t.get("id"))
            if "cm_" in tid:
                reply = f"Solid point by {t.get('author')} ({tid}): queue isolation makes multi-user bots much smoother."
            else:
                reply = f"Appreciate the question ({tid}) — per-key pacing plus jitter prevents thundering herds cleanly."
            out[tid] = {
                "should_reply": True,
                "reply_text": reply,
                "variants": {},
                "variants_json": None,
                "should_like": True,
                "urgency_score": 8,
                "reasoning": "Relevant conversation",
            }
        return out

    async def _run_all():
        with patch.object(state, "get_tenant_browser_worker", side_effect=lambda tid: fake_workers[tid]), patch.object(
            swarm_agents, "scout_and_rank_topics", side_effect=_mock_scout
        ), patch.object(
            ai_engine, "generate_original_content", side_effect=_mock_generate_orig
        ), patch.object(
            ai_engine, "evaluate_tweets_batch", side_effect=_mock_eval_batch
        ):
            # Run Scout -> Postman across both tenants, alongside Reply Guy, Commentator, Curator
            for agent in ("scout", "postman", "reply_guy", "commentator", "curator"):
                results = await asyncio.gather(
                    *(swarm_agents.run_swarm_agent(tid, agent, manual=False) for tid in tenants)
                )
                for r in results:
                    assert r["status"] == "ok", f"{agent} failed: {r}"

    asyncio.run(_run_all())

    db = db_mod.SessionLocal()
    try:
        from models import ProcessedTweet, KnowledgeEntry
        for tid in tenants:
            kb_count = db.query(KnowledgeEntry).filter(KnowledgeEntry.tenant_id == tid).count()
            pt_rows = db.query(ProcessedTweet).filter(ProcessedTweet.tenant_id == tid).all()
            assert kb_count >= 1
            metrics_tags = {r.tweet_metrics or "" for r in pt_rows}
            assert any("Postman" in m for m in metrics_tags)
            assert any("Reply Guy" in m for m in metrics_tags)
            assert any("Commentator" in m for m in metrics_tags)
            assert any("Curator" in m for m in metrics_tags)
    finally:
        db.close()


def test_etag_stable_during_cooldown_and_quota_429_headers(isolated_env):
    import core.state as state
    import database as db_mod
    from routers.analytics import _compute_sync_etag
    from main import app
    from core.dependencies import require_active_tenant_config

    db = db_mod.SessionLocal()
    try:
        cfg = db_mod.get_agent_config(db, tenant_id="etag_tenant")
        stats = {
            "total_processed": 10,
            "pending_approvals": 2,
            "scheduled": 1,
            "daily_used": 3,
            "hourly_used": 1,
        }
        state.tenant_cooldowns["etag_tenant"] = (1_900_000_000.0, 600)
        etag_a = _compute_sync_etag(cfg, stats, 595)
        etag_b = _compute_sync_etag(cfg, stats, 412)
        assert etag_a == etag_b

        # Verify queue full 429 carries X-RateLimit-Type: quota
        cfg.max_pending_queue = 1
        db_mod.record_processed_tweet(
            db,
            tweet_id="full_q_1",
            action_type="reply",
            tweet_text="hi",
            tweet_author="someone",
            tweet_url="https://x.com/someone/status/1",
            generated_text="hello!",
            status="pending_approval",
            tenant_id="etag_tenant",
        )
        db.commit()

        app.dependency_overrides[require_active_tenant_config] = lambda: ("etag_tenant", cfg)
        try:
            client = TestClient(app)
            resp = client.post("/api/generate-original", json={"mode": "post"})
            assert resp.status_code == 429
            assert resp.headers.get("X-RateLimit-Type") == "quota"
        finally:
            app.dependency_overrides.clear()
    finally:
        db.close()


def test_trigger_swarm_agent_unpacks_tenant_tuple(isolated_env):
    from fastapi.testclient import TestClient
    import database as db_mod
    from main import app
    from core.dependencies import require_active_tenant_config
    import routers.swarm as swarm_router

    db = db_mod.SessionLocal()
    try:
        cfg = db_mod.get_agent_config(db, tenant_id="tuple_tenant")
        called = {}

        async def _fake_run(tenant_id: str, agent_name: str, manual: bool = False):
            called["tenant_id"] = tenant_id
            called["agent_name"] = agent_name
            called["manual"] = manual
            assert isinstance(tenant_id, str)
            return {"status": "ok", "agent_name": agent_name}

        app.dependency_overrides[require_active_tenant_config] = lambda: ("tuple_tenant", cfg)
        try:
            with patch.object(swarm_router, "run_swarm_agent", side_effect=_fake_run):
                client = TestClient(app)
                resp = client.post("/api/swarm/agents/curator/run")
                assert resp.status_code == 200
                assert called == {"tenant_id": "tuple_tenant", "agent_name": "curator", "manual": True}
        finally:
            app.dependency_overrides.clear()
    finally:
        db.close()
