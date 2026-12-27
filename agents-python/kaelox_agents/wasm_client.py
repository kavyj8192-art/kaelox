"""Client dispatching plugin/workflow validation to the Rust Wasmtime sandbox."""

from __future__ import annotations

import os
from typing import Any, Dict, List

import httpx


class WasmSandboxClient:
    def __init__(self, core_url: str | None = None) -> None:
        self.core_url = (core_url or os.getenv("KAELOX_CORE_URL", "http://127.0.0.1:7420")).rstrip("/")

    async def validate_wat(
        self,
        plugin_name: str,
        wat_source: str,
        entrypoint: str = "run",
        args: List[int] | None = None,
        fuel_limit: int = 100_000,
    ) -> Dict[str, Any]:
        payload = {
            "plugin_name": plugin_name,
            "wat_or_wasm_base64": wat_source,
            "is_base64_wasm": False,
            "entrypoint": entrypoint,
            "args": args or [],
            "fuel_limit": fuel_limit,
            "max_memory_bytes": 4 * 1024 * 1024,
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(f"{self.core_url}/api/sandbox/run", json=payload)
                r.raise_for_status()
                return r.json()
        except Exception as exc:
            return {
                "plugin_name": plugin_name,
                "valid": False,
                "executed": False,
                "error": f"Rust Wasmtime sandbox unreachable at {self.core_url}: {exc}",
            }
