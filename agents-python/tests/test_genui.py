"""Automated tests for modules/genui OpenUI-Lang registry, validation, SSE stream, and plain-text fallback."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient

_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from kaelox_agents.main import create_app
from modules.genui.registry import (
    LIBRARY_SPEC,
    generate_system_prompt,
    parse_and_validate_genui,
)


def test_genui_prompt_and_validation() -> None:
    prompt = generate_system_prompt()
    for comp in LIBRARY_SPEC["components"]:
        assert comp in prompt

    valid_src = (
        ":::kaelox-ui\n"
        'TelemetryCard({"label":"CPU","value":"24","unit":"%","status":"ok","percent":24})\n'
        'Notice({"tone":"ok","text":"All checks clear."})\n'
        ":::"
    )
    ok = parse_and_validate_genui(valid_src)
    assert ok["valid"] is True
    assert ok["node_count"] == 2
    assert ok["errors"] == []

    # Invalid / unknown component triggers graceful plain-text fallback
    bad_src = ':::kaelox-ui\nEvilHtmlWidget({"html":"<script>"})\nBrokenCall(\n:::'
    bad = parse_and_validate_genui(bad_src)
    assert bad["valid"] is False
    assert bad["node_count"] == 0
    assert len(bad["errors"]) == 2
    assert bad["fallback_text"] is not None


def test_genui_fastapi_and_sse_stream(tmp_path: Path, monkeypatch) -> None:
    cfg = tmp_path / "modules.json"
    cfg.write_text(
        json.dumps({"version": "0.1.0", "local_only": True, "modules": {"genui": {"enabled": True}}}),
        encoding="utf-8",
    )
    monkeypatch.setenv("KAELOX_MODULES_CONFIG", str(cfg))
    app = create_app(data_dir=tmp_path)
    client = TestClient(app)

    st = client.get("/modules/genui/status").json()
    assert st["state"] == "ONLINE" and st["component_count"] == 6

    spec = client.get("/modules/genui/spec").json()
    assert ":::kaelox-ui" in spec["system_prompt"]

    # Render telemetry, horizon, confirmation, and invalid fallback
    for kind in ("telemetry", "audit", "horizon", "memory", "api_search", "confirmation"):
        r = client.post("/modules/genui/render", json={"kind": kind}).json()
        assert r["ok"] is True
        assert r["validation"]["valid"] is True, f"{kind}: {r}"

    bad = client.post("/modules/genui/render", json={"kind": "invalid"}).json()
    assert bad["validation"]["valid"] is False
    assert bad["validation"]["fallback_text"] is not None

    # Progressive SSE stream
    with client.stream("GET", "/modules/genui/stream?kind=telemetry&delay_ms=0") as stream:
        assert stream.status_code == 200
        body = "".join(stream.iter_text())
        assert "TelemetryCard" in body
        assert "event: done" in body
