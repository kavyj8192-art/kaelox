"""Tests for optional sandboxed modules: live_cam, gods_eye, and horizon_radar."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kaelox_agents.main import create_app
from kaelox_agents.modules_bridge import ModulesManager


def _write_temp_config(tmp_path: Path) -> Path:
    cfg = {
        "version": "0.1.0",
        "local_only": True,
        "modules": {
            "live_cam": {
                "enabled": False,
                "consent_required": True,
                "consent_granted": False,
                "preferred_device": "cuda",
                "target_gpu_profile": "RTX 4070 Ti (12 GB)",
                "cpu_fallback": True,
                "max_vram_mb": 4096,
                "enhancer": "none",
                "watermark_local_only": True,
            },
            "gods_eye": {
                "enabled": True,
                "allow_live_public_feeds": False,
                "default_layers": ["satellites", "flights", "seismic", "maritime", "stations"],
                "sensor_mode": "orbital",
            },
            "horizon_radar": {
                "enabled": True,
                "allow_live_rss": False,
                "default_language": "en",
                "supported_languages": ["en", "zh"],
                "schedule": {
                    "enabled": False,
                    "cron": "0 8 * * *",
                    "interval_minutes": 1440,
                    "auto_speak_tts": False,
                },
                "min_score": 6.0,
                "max_items_per_brief": 6,
                "active_profiles": ["ai_systems", "security_eng", "global_tech"],
            },
        },
    }
    p = tmp_path / "modules.json"
    p.write_text(json.dumps(cfg), encoding="utf-8")
    return p


@pytest.mark.asyncio
async def test_live_cam_opt_in_and_consent_gate(tmp_path: Path) -> None:
    mgr = ModulesManager(config_path=_write_temp_config(tmp_path))

    # Disabled by default
    st = mgr.live_cam.status()
    assert st["enabled"] is False
    assert st["state"] == "OFF"
    assert st["local_only"] is True

    # Cannot start while disabled
    blocked = mgr.live_cam.start(consent_granted=True)
    assert blocked["ok"] is False

    # Enable flag, still blocked without explicit consent
    mgr.live_cam.configure(enabled=True, consent_granted=False)
    blocked2 = mgr.live_cam.start()
    assert blocked2["ok"] is False

    # Grant consent -> starts cleanly (CPU fallback or CUDA)
    started = mgr.live_cam.start(source_image="avatar.png", consent_granted=True)
    assert started["ok"] is True
    assert started["status"]["state"] == "ONLINE"
    assert started["status"]["execution_provider"] in ("CUDAExecutionProvider", "CPUExecutionProvider")

    # Single-image dry-run check
    chk = mgr.live_cam.process_single_image_check("avatar.png", "frame.png")
    assert chk["ok"] is True
    assert chk["watermark_applied"] is True

    stopped = mgr.live_cam.stop()
    assert stopped["status"]["state"] == "IDLE"


@pytest.mark.asyncio
async def test_gods_eye_offline_feeds_and_layers(tmp_path: Path) -> None:
    mgr = ModulesManager(config_path=_write_temp_config(tmp_path))
    feed = await mgr.gods_eye.fetch_feeds(layers=["satellites", "seismic"])
    assert feed["source_mode"] == "offline_fallback"
    layers_seen = {f["layer"] for f in feed["features"]}
    assert layers_seen == {"satellites", "seismic"}
    assert mgr.gods_eye.status()["state"] == "ONLINE"


@pytest.mark.asyncio
async def test_horizon_radar_bilingual_and_schedule(tmp_path: Path) -> None:
    mgr = ModulesManager(config_path=_write_temp_config(tmp_path))

    en = await mgr.horizon_radar.generate_brief(language="en")
    assert en["ok"] is True
    assert en["language"] == "en"
    assert len(en["items"]) >= 3
    assert "Horizon briefing" in en["tts_script"]

    zh = await mgr.horizon_radar.generate_brief(language="zh")
    assert zh["ok"] is True
    assert zh["language"] == "zh"
    assert "Horizon" in zh["headline"]
    assert "简报" in zh["tts_script"]

    updated = mgr.horizon_radar.configure(schedule_enabled=True, interval_minutes=360, auto_speak_tts=True)
    assert updated["schedule"]["enabled"] is True
    assert updated["schedule"]["interval_minutes"] == 360
    assert updated["schedule"]["next_run_iso"] is not None


@pytest.mark.asyncio
async def test_modules_fastapi_and_grpc_rpc(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    app.state.modules = ModulesManager(config_path=_write_temp_config(tmp_path))
    client = TestClient(app)

    assert client.get("/modules/status").status_code == 200
    assert client.get("/modules/gods_eye/feeds?layers=satellites").json()["features"]
    assert client.post("/modules/horizon/brief", json={"language": "zh"}).json()["language"] == "zh"
    assert client.get("/modules/live_cam/status").json()["state"] == "OFF"

    # gRPC round-trip verifying updated proto schema
    import grpc
    from kaelox_agents.grpc_server import start_grpc_server
    from kaelox_agents.proto import kaelox_pb2, kaelox_pb2_grpc

    srv = await start_grpc_server(app.state.swarm, app.state.voice, port=50057, modules=app.state.modules)
    try:
        async with grpc.aio.insecure_channel("127.0.0.1:50057") as ch:
            stub = kaelox_pb2_grpc.KaeloxSwarmServiceStub(ch)
            ms = await stub.GetModulesStatus(kaelox_pb2.HealthStatus(service="test"))
            assert len(ms.modules) == 8
            names = {m.name for m in ms.modules}
            assert {
                "live_cam",
                "gods_eye",
                "horizon_radar",
                "api_registry",
                "redteam_lab",
                "genui",
                "openultron_pilot",
                "trading_agents",
            } == names
            ge = await stub.GetGodsEyeFeed(kaelox_pb2.GodsEyeRequest(layers=["satellites", "flights"]))
            assert len(ge.features) >= 2
            hb = await stub.GenerateHorizonBrief(kaelox_pb2.HorizonBriefRequest(language="en", max_items=4))
            assert len(hb.items) == 4
    finally:
        await srv.stop(0)
