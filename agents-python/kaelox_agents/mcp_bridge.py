"""Native MCP (Model Context Protocol) tool registry & coding-agent bridge."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Dict, List

from .contracts import PermissionTier
from .memory import LocalVectorMemory
from .permissions import PermissionGate
from .registry import ToolRegistry
from .wasm_client import WasmSandboxClient

ToolFn = Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]


@dataclass
class McpToolSpec:
    name: str
    description: str
    tier: PermissionTier
    input_schema: Dict[str, Any]
    handler: ToolFn


class McpBridge:
    def __init__(
        self,
        memory: LocalVectorMemory,
        permissions: PermissionGate,
        wasm_client: WasmSandboxClient,
        ultron_worker: Any = None,
    ) -> None:
        self.memory = memory
        self.permissions = permissions
        self.wasm_client = wasm_client
        self.ultron_worker = ultron_worker
        self._register_builtins()

    def _register_builtins(self) -> None:
        ToolRegistry.clear()

        async def tool_memory_search(args: Dict[str, Any]) -> Dict[str, Any]:
            hits = self.memory.search(str(args.get("query", "")), limit=int(args.get("limit", 5)))
            return {"results": [h.model_dump() for h in hits]}

        async def tool_knowledge_brief(args: Dict[str, Any]) -> Dict[str, Any]:
            topic = str(args.get("topic", "Kaelox"))
            return {"markdown": self.memory.synthesize_doc(topic)}

        async def tool_wasm_validate(args: Dict[str, Any]) -> Dict[str, Any]:
            return await self.wasm_client.validate_wat(
                plugin_name=str(args.get("plugin_name", "mcp_plugin")),
                wat_source=str(args.get("wat_source", "")),
                entrypoint=str(args.get("entrypoint", "run")),
                args=[int(x) for x in args.get("args", [])],
            )

        async def tool_ci_plan(args: Dict[str, Any]) -> Dict[str, Any]:
            target = str(args.get("target", "core-rust"))
            return {
                "target": target,
                "steps": [
                    "cargo test --tests",
                    "pytest -q",
                    "npm run build",
                    "POST /api/audit (local hardening check)",
                ],
                "note": "Read-only CI plan ready; execution requires explicit confirmation.",
            }

        specs = [
            McpToolSpec(
                name="kaelox.memory.search",
                description="Hybrid RRF search across strictly local vector memory.",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {"query": {"type": "string"}, "limit": {"type": "integer"}}, "required": ["query"]},
                handler=tool_memory_search,
            ),
            McpToolSpec(
                name="kaelox.memory.brief",
                description="Synthesize a Markdown knowledge brief from local documents & KG.",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {"topic": {"type": "string"}}, "required": ["topic"]},
                handler=tool_knowledge_brief,
            ),
            McpToolSpec(
                name="kaelox.sandbox.validate_wat",
                description="Validate and execute a deterministic WAT plugin inside Rust Wasmtime sandbox.",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {"plugin_name": {"type": "string"}, "wat_source": {"type": "string"}, "args": {"type": "array"}}, "required": ["wat_source"]},
                handler=tool_wasm_validate,
            ),
            McpToolSpec(
                name="kaelox.code.ci_plan",
                description="Generate local coding-agent / Antigravity CI verification plan.",
                tier=PermissionTier.CONFIRM_REQUIRED,
                input_schema={"type": "object", "properties": {"target": {"type": "string"}}},
                handler=tool_ci_plan,
            ),
        ]
        async def tool_diff_review(args: Dict[str, Any]) -> Dict[str, Any]:
            diff_text = str(args.get("diff", ""))
            lines = diff_text.splitlines()
            added = sum(1 for l in lines if l.startswith("+") and not l.startswith("+++"))
            removed = sum(1 for l in lines if l.startswith("-") and not l.startswith("---"))
            risks = []
            for marker, note in (("unwrap()", "Potential panic via unwrap() in Rust"), ("eval(", "Avoid dynamic eval()"), ("TODO", "Unresolved TODO present"), ("0.0.0.0", "Wide network bind 0.0.0.0")):
                if marker in diff_text:
                    risks.append(note)
            return {"lines_added": added, "lines_removed": removed, "defensive_notes": risks}

        specs.append(
            McpToolSpec(
                name="kaelox.code.diff_review",
                description="Perform local read-only defensive code review on a git diff snippet.",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {"diff": {"type": "string"}}, "required": ["diff"]},
                handler=tool_diff_review,
            )
        )

        # OpenUltron Pilot tools (Skills-as-Tools, Doctor, No-LLM Macro Preview)
        async def tool_ultron_skills(_args: Dict[str, Any]) -> Dict[str, Any]:
            if self.ultron_worker is None:
                return {"skills": [], "note": "OpenUltron pilot not attached."}
            return {"skills": self.ultron_worker.list_skills()}

        async def tool_ultron_doctor(_args: Dict[str, Any]) -> Dict[str, Any]:
            if self.ultron_worker is None:
                return {"ok": False, "note": "OpenUltron pilot not attached."}
            return self.ultron_worker.execute_tool_chain([{"tool": "system.doctor", "args": {}}], dry_run=True)

        async def tool_ultron_macro_preview(args: Dict[str, Any]) -> Dict[str, Any]:
            if self.ultron_worker is None:
                return {"ok": False, "note": "OpenUltron pilot not attached."}
            name = str(args.get("name", "morning_health_check"))
            return self.ultron_worker.replay_macro(name, dry_run=True, confirmed=False)

        specs.extend([
            McpToolSpec(
                name="kaelox.ultron.skills_list",
                description="List OpenUltron SKILL.md local automation tools and permission tiers.",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {}},
                handler=tool_ultron_skills,
            ),
            McpToolSpec(
                name="kaelox.ultron.doctor",
                description="Run OpenUltron local privacy/eBPF/voice readiness diagnostics (read-only).",
                tier=PermissionTier.ALLOWED,
                input_schema={"type": "object", "properties": {}},
                handler=tool_ultron_doctor,
            ),
            McpToolSpec(
                name="kaelox.ultron.macro_preview",
                description="Dry-run preview a saved deterministic no-LLM Teach-a-Task macro.",
                tier=PermissionTier.CONFIRM_REQUIRED,
                input_schema={"type": "object", "properties": {"name": {"type": "string"}}},
                handler=tool_ultron_macro_preview,
            ),
        ])

        for s in specs:
            ToolRegistry.register_value(s.name, s)

    def list_tools(self) -> List[Dict[str, Any]]:
        out = []
        for _, spec in ToolRegistry.items():
            assert isinstance(spec, McpToolSpec)
            out.append(
                {
                    "name": spec.name,
                    "description": spec.description,
                    "permission_tier": spec.tier.value,
                    "input_schema": spec.input_schema,
                }
            )
        return out

    async def invoke(self, tool_name: str, arguments: Dict[str, Any], confirmed: bool = False) -> Dict[str, Any]:
        if not ToolRegistry.contains(tool_name):
            return {"ok": False, "error": f"Unknown MCP tool: {tool_name}"}
        spec = ToolRegistry.get(tool_name)
        assert isinstance(spec, McpToolSpec)
        gate = self.permissions.check(f"mcp:{tool_name}", spec.tier, confirmed=confirmed)
        if not gate["allowed"]:
            return {
                "ok": False,
                "blocked": True,
                "permission_tier": spec.tier.value,
                "error": f"Tool '{tool_name}' requires explicit user confirmation.",
            }
        data = await spec.handler(arguments)
        return {"ok": True, "tool": tool_name, "result": data}

    async def handle_rpc(self, request: Dict[str, Any]) -> Dict[str, Any]:
        """Standard MCP JSON-RPC 2.0 endpoint for Antigravity / external coding tools."""
        req_id = request.get("id")
        method = request.get("method", "")
        params = request.get("params") or {}

        if method == "initialize":
            result: Any = {
                "protocolVersion": "2024-11-05",
                "serverInfo": {"name": "kaelox-mcp", "version": "0.1.0"},
                "capabilities": {"tools": {}, "resources": {}},
            }
        elif method == "tools/list":
            result = {"tools": self.list_tools()}
        elif method == "tools/call":
            name = str(params.get("name", ""))
            args = dict(params.get("arguments") or {})
            confirmed = bool(params.get("confirmed", False))
            res = await self.invoke(name, args, confirmed=confirmed)
            result = {"content": [{"type": "json", "json": res}], "isError": not res.get("ok", False)}
        elif method == "resources/list":
            kg = self.memory.knowledge_graph()
            result = {
                "resources": [
                    {
                        "uri": "kaelox://memory/knowledge-graph",
                        "name": "Local Knowledge Graph",
                        "mimeType": "application/json",
                        "size": kg["document_count"],
                    }
                ]
            }
        elif method == "resources/read":
            uri = str(params.get("uri", ""))
            if uri == "kaelox://memory/knowledge-graph":
                result = {"contents": [{"uri": uri, "mimeType": "application/json", "text": str(self.memory.knowledge_graph())}]}
            else:
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32002, "message": f"Unknown resource: {uri}"}}
        else:
            return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}

        return {"jsonrpc": "2.0", "id": req_id, "result": result}
