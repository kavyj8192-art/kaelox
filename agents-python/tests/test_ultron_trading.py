"""Tests for OpenUltron Pilot and TradingAgents (strictly research-only) modules."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kaelox_agents.main import create_app
from kaelox_agents.modules_bridge import ModulesManager
from kaelox_agents.nlu import detect_intent


def _temp_config(tmp_path: Path) -> Path:
    cfg = {
        "version": "0.1.0",
        "local_only": True,
        "modules": {
            "live_cam": {"enabled": False, "consent_required": True, "consent_granted": False},
            "gods_eye": {"enabled": True, "allow_live_public_feeds": False},
            "horizon_radar": {"enabled": True, "allow_live_rss": False, "default_language": "en", "supported_languages": ["en", "zh"]},
            "api_registry": {"enabled": True, "allow_live_calls": False},
            "redteam_lab": {"enabled": False, "consent_required": True, "authorized_confirmed": False},
            "genui": {"enabled": True},
            "openultron_pilot": {
                "enabled": True,
                "dry_run_default": True,
                "require_confirmation_for_actions": True,
                "no_analytics": True,
                "no_auto_updater": True,
                "never_learn_passwords": True,
                "local_only": True,
                "badge": "LOCAL PILOT · CONFIRM GATED",
            },
            "trading_agents": {
                "enabled": True,
                "research_only": True,
                "live_trading_enabled": False,
                "allow_live_market_data": False,
                "encrypted_emergency_backup_enabled": False,
                "max_debate_rounds": 2,
                "local_only": True,
                "badge": "RESEARCH ONLY · NO LIVE TRADES",
            },
        },
    }
    p = tmp_path / "modules.json"
    p.write_text(json.dumps(cfg), encoding="utf-8")
    return p


def test_openultron_skills_secret_redaction_and_confirmation_gate(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DO_NOT_TRACK", "1")
    mgr = ModulesManager(config_path=_temp_config(tmp_path), data_dir=tmp_path)
    pilot = mgr.openultron_pilot

    st = pilot.status()
    assert st["enabled"] is True
    assert st["local_only"] is True
    assert st["never_learn_passwords"] is True
    assert st["no_analytics"] is True
    assert st["privacy_env"]["DO_NOT_TRACK"] is True

    skills = pilot.list_skills()
    names = {s["name"] for s in skills}
    assert {"desktop.open_check", "system.doctor", "clipboard.redact_note", "automation.schedule_preview"}.issubset(names)

    # Reject password/credential fields outright
    bad_pw = pilot.record_macro("login_macro", [{"tool": "open_app", "args": {"password": "hunter2"}}])
    assert bad_pw["ok"] is False
    assert bad_pw["blocked"] is True

    # Reject dangerous shell commands
    bad_cmd = pilot.record_macro("danger_macro", [{"tool": "run_command", "args": {"cmd": "rm -rf /"}}])
    assert bad_cmd["ok"] is False
    assert bad_cmd["blocked"] is True

    # Auto-redact inline secret tokens in allowed macro notes
    rec = pilot.record_macro(
        "note_macro",
        [{"tool": "clipboard.redact_note", "args": {"text": "api key sk-1234567890abcdef1234"}}],
    )
    assert rec["ok"] is True
    assert rec["redactions_applied"] >= 1
    assert "sk-1234567890" not in json.dumps(rec["steps"])

    # Structured tool-chain dry-run returns zero LLM tokens used
    replay_dry = pilot.replay_macro("morning_health_check", dry_run=True, confirmed=False)
    assert replay_dry["ok"] is True
    assert replay_dry["model"] == "deterministic-no-llm"
    assert replay_dry["usage"]["llm_invoked"] is False
    assert len(replay_dry["tool_results"]) == 3

    # Non-dry-run on confirm_required skill MUST wait for explicit confirmation
    chain_blocked = pilot.execute_tool_chain(
        [{"tool": "workspace.apply_note", "args": {"note": "test"}}],
        dry_run=False,
        confirmed=False,
    )
    assert chain_blocked["ok"] is False
    assert chain_blocked["requires_confirmation"] is True

    chain_ok = pilot.execute_tool_chain(
        [{"tool": "workspace.apply_note", "args": {"note": "approved note"}}],
        dry_run=False,
        confirmed=True,
    )
    assert chain_ok["ok"] is True
    assert chain_ok["tool_results"][0]["status"] == "executed"

    # Missing precondition halts replay safely
    pre_fail = pilot.execute_tool_chain(
        [{"tool": "desktop.open_check", "args": {}, "precondition": "file:/nonexistent/kaelox_missing.flag"}],
        dry_run=True,
    )
    assert pre_fail["ok"] is False
    assert pre_fail["tool_results"][0]["status"] == "precondition_failed"


@pytest.mark.asyncio
async def test_trading_agents_research_only_debate_and_backup_guard(tmp_path: Path) -> None:
    mgr = ModulesManager(config_path=_temp_config(tmp_path), data_dir=tmp_path)
    ta = mgr.trading_agents

    # Hard invariant: live trading cannot be enabled via config
    attempt_enable = ta.configure(live_trading_enabled=True)
    assert attempt_enable["ok"] is False
    assert attempt_enable["blocked"] is True
    assert ta.status()["live_trading_enabled"] is False

    # Hard invariant: execution actions are blocked
    for act in ("buy", "sell", "place_order", "execute_order", "broker_connect"):
        chk = await ta.analyze("NVDA", action=act)
        assert chk["ok"] is False
        assert chk["blocked"] is True

    # Valid research report produces 4 analysts, Bull/Bear debate, Risk Committee & valid GenUI block
    report = await ta.analyze("NVDA", horizon="swing", debate_rounds=2)
    assert report["ok"] is True
    assert report["research_only"] is True
    assert report["live_trading_enabled"] is False
    assert set(report["analysts"].keys()) == {"fundamentals", "sentiment", "news", "technical"}
    tech = report["analysts"]["technical"]["metrics"]
    assert 0.0 <= tech["rsi_14"] <= 100.0
    assert tech["sma_20"] > 0
    assert len(report["debate"]) == 4  # 2 rounds x (BULL + BEAR)
    assert report["risk_committee"]["execution_gate"].startswith("BLOCKED")

    # Verify GenUI block validates cleanly under OpenUI-Lang registry
    val = mgr.genui.validate(report["genui_block"])
    assert val["valid"] is True

    # Encrypted emergency backup is OFF by default
    b_off = ta.export_encrypted_backup("StrongPassphrase!1")
    assert b_off["ok"] is False
    assert b_off["blocked"] is True

    # When explicitly enabled locally, writes encrypted local file with cloud_uploaded=False
    ta.configure(encrypted_emergency_backup_enabled=True)
    b_ok = ta.export_encrypted_backup("StrongPassphrase!1")
    assert b_ok["ok"] is True
    assert b_ok["cloud_uploaded"] is False
    assert b_ok["local_only"] is True
    enc_path = Path(b_ok["path"])
    assert enc_path.exists()
    raw_enc = enc_path.read_text(encoding="utf-8")
    assert "NVDA" not in raw_enc  # Ciphertext does not leak plaintext ticker


def test_nlu_and_fastapi_and_mcp_integration(tmp_path: Path) -> None:
    # NLU intent routing
    assert detect_intent("openultron pilot kholo").intent == "openultron_pilot"
    assert detect_intent("analyze NVDA").intent == "trading_research"
    assert detect_intent("share research RELIANCE.NS").params["ticker"] == "RELIANCE.NS"
    blocked = detect_intent("buy stock NVDA right now")
    assert blocked.intent == "trading_blocked"
    assert blocked.params["live_trading_enabled"] is False

    app = create_app(data_dir=tmp_path)
    app.state.modules = ModulesManager(config_path=_temp_config(tmp_path), data_dir=tmp_path)
    app.state.mcp.ultron_worker = app.state.modules.openultron_pilot
    client = TestClient(app)

    # MCP includes OpenUltron tools
    tools = client.get("/mcp/tools").json()["tools"]
    tool_names = {t["name"] for t in tools}
    assert {"kaelox.ultron.skills_list", "kaelox.ultron.doctor", "kaelox.ultron.macro_preview"}.issubset(tool_names)

    # OpenUltron API endpoints
    assert client.get("/modules/openultron/status").status_code == 200
    assert len(client.get("/modules/openultron/skills").json()["skills"]) >= 6
    rep = client.post("/modules/openultron/replay", json={"name": "morning_health_check", "dry_run": True}).json()
    assert rep["ok"] is True

    # TradingAgents API endpoints
    assert client.get("/modules/trading_agents/status").json()["live_trading_enabled"] is False
    blk = client.post("/modules/trading_agents/order_block_check", json={"action": "place_order"}).json()
    assert blk["blocked"] is True
    an = client.post("/modules/trading_agents/analyze", json={"ticker": "TCS.NS", "debate_rounds": 1}).json()
    assert an["ok"] is True
    assert an["ticker"] == "TCS.NS"
    assert an["live_trading_enabled"] is False
