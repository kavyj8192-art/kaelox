"""Tests for modules/api_registry and defensive opt-in modules/redteam_lab."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from kaelox_agents.main import create_app
from modules.api_registry.worker import ApiRegistryWorker
from modules.redteam_lab.worker import RedTeamLabWorker


def _write_cfg(tmp_path: Path) -> Path:
    cfg_path = tmp_path / "modules.json"
    cfg_path.write_text(
        json.dumps(
            {
                "version": "0.1.0",
                "local_only": True,
                "modules": {
                    "api_registry": {
                        "enabled": True,
                        "allow_live_calls": False,
                        "cache_ttl_secs": 3600,
                        "rate_limit_per_minute": 2,
                        "allowed_hosts": ["api.open-meteo.com"],
                        "blocked_auth_bypass": True,
                    },
                    "redteam_lab": {
                        "enabled": False,
                        "consent_required": True,
                        "authorized_confirmed": False,
                        "local_only": True,
                        "allow_external_targets": False,
                        "allowed_target_scopes": ["127.0.0.1", "localhost", "::1"],
                        "max_files_scanned": 50,
                        "badge": "LAB / AUTHORIZED ONLY",
                    },
                },
            }
        ),
        encoding="utf-8",
    )
    return cfg_path


@pytest.mark.asyncio
async def test_api_registry_cache_allowlist_and_rate_limit(tmp_path: Path) -> None:
    cfg = _write_cfg(tmp_path)
    worker = ApiRegistryWorker(config_path=cfg)

    # Search works offline from local catalog
    res = worker.search(query="weather", https_only=True)
    assert res["ok"] is True
    assert res["source_mode"] == "local_cached_catalog"
    assert any(e["name"] == "Open-Meteo" and e["allowlisted"] for e in res["results"])

    # Blocks unapproved host
    blk_host = await worker.fetch_proxy("https://evil.example.org/data")
    assert blk_host["ok"] is False and blk_host["blocked"] is True

    # Blocks non-HTTPS, loopback, and metadata IP
    assert (await worker.fetch_proxy("http://api.open-meteo.com/v1/forecast"))["blocked"] is True
    assert (await worker.fetch_proxy("https://127.0.0.1/secret"))["blocked"] is True
    assert (await worker.fetch_proxy("https://169.254.169.254/latest/meta-data"))["blocked"] is True

    # Blocks live call when allow_live_calls is False
    blk_off = await worker.fetch_proxy("https://api.open-meteo.com/v1/forecast")
    assert blk_off["ok"] is False and blk_off["source_mode"] == "offline_guard"

    # Rejects wildcard and private IP entries in allowlist config
    st = worker.configure(allowed_hosts=["*", "127.0.0.1", "10.0.0.5", "wttr.in"])
    assert st["allowed_hosts"] == ["wttr.in"]

    # Enforces rate limit window (2/min)
    worker._request_timestamps.extend([time.monotonic(), time.monotonic()])
    limited = worker.check_policy("https://wttr.in/?format=j1")
    assert limited["allowed"] is False and "Rate limit" in limited["reason"]


def test_redteam_lab_opt_in_scope_and_defensive_review(tmp_path: Path) -> None:
    cfg = _write_cfg(tmp_path)
    ws = tmp_path / "workspace"
    ws.mkdir()
    sample = ws / "app.py"
    sample.write_text('host = "0.0.0.0"\napi_key = "SUPER_FAKE_TEST_KEY_123456789"\n', encoding="utf-8")

    worker = RedTeamLabWorker(config_path=cfg, workspace_root=ws)
    st = worker.status()
    assert st["enabled"] is False
    assert st["state"] == "OFF"
    assert st["badge"] == "LAB / AUTHORIZED ONLY"
    assert st["allow_external_targets"] is False

    # Cannot enable without explicit authorization confirmation
    denied = worker.configure(enabled=True, authorized_confirmed=False)
    assert denied["ok"] is False and denied["blocked"] is True

    # Enable with explicit confirmation
    enabled = worker.configure(enabled=True, authorized_confirmed=True)
    assert enabled["ok"] is True and enabled["status"]["state"] == "ONLINE"

    # Blocks external domains, external IPs, and path traversal outside workspace
    for bad in ("https://example.com", "8.8.8.8", "example.org", "/etc/passwd", "../outside"):
        r = worker.assess(target=bad, authorized_confirmed=True)
        assert r["ok"] is False and r["blocked"] is True, f"Should block {bad}: {r}"

    # Allows local workspace defensive static hygiene review (redacted)
    ok_ws = worker.assess(target=".", profile="owasp_stride", authorized_confirmed=True)
    assert ok_ws["ok"] is True
    assert ok_ws["external_scanning_performed"] is False
    assert ok_ws["badge"] == "LAB / AUTHORIZED ONLY"
    ids = {f["id"] for f in ok_ws["findings"]}
    assert "WILDCARD_BIND" in ids
    assert "HARDCODED_SECRET_HINT" in ids
    assert "SUPER_FAKE_TEST_KEY_123456789" not in json.dumps(ok_ws)

    # Allows loopback checklist review (no active probing)
    ok_lb = worker.assess(target="http://127.0.0.1:7420", authorized_confirmed=True)
    assert ok_lb["ok"] is True and ok_lb["scope_kind"] == "loopback_url"

    # Revoke disables & resets confirmation
    rev = worker.revoke_authorization()
    assert rev["status"]["state"] == "OFF" and rev["status"]["authorized_confirmed"] is False


def test_new_modules_fastapi_and_nlu(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _write_cfg(tmp_path)
    monkeypatch.setenv("KAELOX_MODULES_CONFIG", str(cfg))
    app = create_app(data_dir=tmp_path)
    client = TestClient(app)

    # Both new modules exposed in /modules/status
    names = {m["name"] for m in client.get("/modules/status").json()["modules"]}
    assert "api_registry" in names and "redteam_lab" in names

    # Terminal / NLU routing for api search & redteam lab
    r_api = client.post("/nlu/route", json={"text": "api search weather", "session_id": "m1"}).json()
    assert r_api["intent"] == "api_search"
    assert r_api["executed_result"]["ok"] is True
    assert len(r_api["executed_result"]["results"]) >= 1

    r_lab = client.post("/nlu/route", json={"text": "redteam lab kholo", "session_id": "m1"}).json()
    assert r_lab["intent"] == "redteam_lab"
    assert r_lab["requires_confirmation"] is True
    assert r_lab["target_tab"] == "redteam"

    # Direct FastAPI endpoints
    assert client.get("/modules/api_registry/categories").status_code == 200
    assert client.get("/modules/redteam_lab/profiles").json()["badge"] == "LAB / AUTHORIZED ONLY"
    assert client.post("/modules/redteam_lab/assess", json={"target": "example.com", "authorized_confirmed": True}).json()["blocked"] is True
