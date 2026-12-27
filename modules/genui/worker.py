"""Generative UI worker integrated with config/modules.json and SSE streaming."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional

from modules.genui.registry import (
    LIBRARY_SPEC,
    build_api_search_ui,
    build_audit_ui,
    build_confirmation_ui,
    build_horizon_ui,
    build_memory_ui,
    build_telemetry_ui,
    generate_system_prompt,
    parse_and_validate_genui,
)
from modules.registry import ModuleState, get_module_section, update_module_section


@dataclass
class GenUiWorker:
    config_path: Optional[Path] = None
    last_error: str = ""

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("genui", self.config_path)

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        enabled = bool(cfg.get("enabled", True))
        return {
            "name": "genui",
            "enabled": enabled,
            "state": ModuleState.ONLINE.value if enabled else ModuleState.OFF.value,
            "device": "renderer",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "detail": f"OpenUI-Lang · {len(LIBRARY_SPEC['components'])} typed components · Zod-validated",
            "last_error": self.last_error,
            "local_only": True,
            "dialect": LIBRARY_SPEC["dialect"],
            "component_count": len(LIBRARY_SPEC["components"]),
            "components": list(LIBRARY_SPEC["components"].keys()),
        }

    def configure(self, enabled: Optional[bool] = None) -> Dict[str, Any]:
        if enabled is not None:
            update_module_section("genui", {"enabled": bool(enabled)}, self.config_path)
        return self.status()

    def spec(self, compact: bool = False) -> Dict[str, Any]:
        return {
            "library": LIBRARY_SPEC,
            "system_prompt": generate_system_prompt(compact=compact),
        }

    def validate(self, source: str) -> Dict[str, Any]:
        return parse_and_validate_genui(source)

    def render_sample(self, kind: str = "telemetry", payload: Optional[Dict[str, Any]] = None) -> str:
        data = payload or {}
        if kind == "audit":
            return build_audit_ui(data or {
                "score": 94,
                "checks_run": 6,
                "scope": "local-workspace",
                "findings": [
                    {"severity": "low", "id": "VAULT_LOCKED", "summary": "Vault is locked (recommended while idle)."},
                ],
            })
        if kind == "horizon":
            return build_horizon_ui(data or {
                "language": "en",
                "headline": "Horizon Daily Briefing · GenUI Stream",
                "source_mode": "offline_fallback",
                "items": [
                    {"title": "4-bit KV-cache quantization cuts local VRAM 38%", "summary": "Keeps 14B models responsive on 12 GB GPUs.", "source": "Local Inference", "score": 9.6, "profile": "ai_systems", "url": "https://kaelox.local/kv"},
                    {"title": "Fuel-metered Wasmtime sandboxes isolate AI tools", "summary": "Zero host imports before runtime promotion.", "source": "Defensive Ops", "score": 9.2, "profile": "security_eng", "url": "https://kaelox.local/wasm"},
                ],
            })
        if kind == "memory":
            return build_memory_ui(
                str(data.get("query", "Wasmtime")),
                data.get("results") or [
                    {"source": "core-rust/src/sandbox.rs", "doc_type": "code", "score": 0.94, "snippet": "Fuel-metered deterministic WASM plugin execution"},
                ],
            )
        if kind == "api_search":
            return build_api_search_ui(
                str(data.get("query", "weather")),
                data.get("results") or [
                    {"name": "Open-Meteo", "category": "Weather", "auth": "No", "allowlisted": True, "host": "api.open-meteo.com"},
                ],
            )
        if kind == "confirmation":
            return build_confirmation_ui(
                title=str(data.get("title", "Confirm Local Action")),
                description=str(data.get("description", "Review this local action before running it.")),
                action_command=str(data.get("action_command", "status")),
                confirm_label=str(data.get("confirm_label", "Run Check")),
                severity=str(data.get("severity", "confirm")),
            )
        if kind == "invalid":
            return ":::kaelox-ui\nUnknownHackCard({\"bad\":true})\nNotValidSyntax(\n:::"
        return build_telemetry_ui(
            cpu_percent=float(data.get("cpu_percent", 26.0)),
            ram_used_mb=int(data.get("ram_used_mb", 5420)),
            ram_total_mb=int(data.get("ram_total_mb", 16384)),
            gpu_name=str(data.get("gpu_name", "CPU MODE (RTX 4070 Ti profile ready)")),
            vram_used_mb=int(data.get("vram_used_mb", 0)),
            vram_total_mb=int(data.get("vram_total_mb", 0)),
            scaling_tier=str(data.get("scaling_tier", "balanced")),
            subsystems=data.get("subsystems") or {"rust_core": "online", "python_swarm": "online", "ipc_socket": "active"},
        )

    async def stream_lines(self, kind: str = "telemetry", delay_s: float = 0.14) -> AsyncIterator[str]:
        block = self.render_sample(kind)
        for line in block.splitlines():
            yield line
            if delay_s > 0:
                await asyncio.sleep(delay_s)
