"""
Verification tests for split Vercel (frontend) + Render (backend) deployment:
- CORS origin & header preflight (Authorization, If-None-Match)
- Exposed response headers (ETag, X-RateLimit-Type, Retry-After)
- Safe frontend redirect resolution (FRONTEND_URL) for password reset & billing
- Root `/` JSON status response in split-deployment API mode
"""

import importlib
import os
import sys
import tempfile
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)


@pytest.fixture(scope="module")
def split_db():
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    os.environ["DATABASE_URL"] = f"sqlite:///{tmp.name}"
    os.environ["AUTH_SECRET_KEY"] = "split-deploy-test-secret-key-32-chars"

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


def test_cors_exposed_headers_and_root_split_mode(split_db):
    import database as db_mod
    import main
    from core.dependencies import get_current_tenant, require_active_tenant_config
    from core.security import resolve_safe_app_base_url

    vercel_origin = "https://swarm-ui.vercel.app"
    with patch.dict(
        os.environ,
        {
            "ENVIRONMENT": "production",
            "FRONTEND_URL": f"{vercel_origin}/",
            "CORS_ORIGINS": "https://admin-swarm.vercel.app",
        },
        clear=False,
    ):
        # 1. Verify safe app base URL targets Vercel frontend and blocks attackers
        assert resolve_safe_app_base_url(vercel_origin) == vercel_origin
        assert resolve_safe_app_base_url("https://evil-phishing.example.com") == vercel_origin
        assert resolve_safe_app_base_url(None) == vercel_origin

        # Reload main under production + FRONTEND_URL env so CORSMiddleware binds those origins
        importlib.reload(main)
        assert vercel_origin in main.build_allowed_cors_origins()

        db = db_mod.SessionLocal()
        try:
            cfg = db_mod.get_agent_config(db, tenant_id="split_tenant")
            cfg.max_pending_queue = 1
            db_mod.record_processed_tweet(
                db,
                tweet_id="split_q_1",
                action_type="reply",
                tweet_text="hello world",
                tweet_author="someone",
                tweet_url="https://x.com/someone/status/123",
                generated_text="nice post!",
                status="pending_approval",
                tenant_id="split_tenant",
            )
            db.commit()

            main.app.dependency_overrides[get_current_tenant] = lambda: "split_tenant"
            main.app.dependency_overrides[require_active_tenant_config] = lambda: ("split_tenant", cfg)

            client = TestClient(main.app)

            # 2. Cross-origin preflight with Authorization + If-None-Match
            preflight = client.options(
                "/api/dashboard/sync",
                headers={
                    "Origin": vercel_origin,
                    "Access-Control-Request-Method": "GET",
                    "Access-Control-Request-Headers": "authorization,if-none-match",
                },
            )
            assert preflight.status_code == 200
            assert preflight.headers.get("access-control-allow-origin") == vercel_origin
            allow_hdrs = (preflight.headers.get("access-control-allow-headers") or "").lower()
            assert "if-none-match" in allow_hdrs
            assert "authorization" in allow_hdrs

            # 3. Cross-origin sync exposes ETag header cleanly
            sync_resp = client.get("/api/dashboard/sync", headers={"Origin": vercel_origin})
            assert sync_resp.status_code == 200
            assert sync_resp.headers.get("access-control-allow-origin") == vercel_origin
            expose = (sync_resp.headers.get("access-control-expose-headers") or "").lower()
            assert "etag" in expose
            assert "x-ratelimit-type" in expose

            # 4. Cross-origin 429 quota response exposes X-RateLimit-Type
            quota_resp = client.post(
                "/api/generate-original",
                json={"mode": "post"},
                headers={"Origin": vercel_origin},
            )
            assert quota_resp.status_code == 429
            assert quota_resp.headers.get("X-RateLimit-Type") == "quota"
            assert quota_resp.headers.get("access-control-allow-origin") == vercel_origin

            # 5. Root GET / returns clean API status JSON instead of 404 when FRONTEND_URL is set
            root_resp = client.get("/")
            assert root_resp.status_code == 200
            body = root_resp.json()
            assert body["status"] == "ok"
            assert body["service"] == "Swarm Backend API"
            assert body["frontend_url"] == vercel_origin
        finally:
            main.app.dependency_overrides.clear()
            db.close()

    # Restore main module state outside patched production env
    importlib.reload(main)
