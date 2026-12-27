"""FastAPI application for Kaelox Python Multi-Agent Swarm & ML Layer."""

from __future__ import annotations

import asyncio
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .contracts import (
    ConversationClearRequest,
    FeedbackRequest,
    McpInvokeRequest,
    MemoryIngestRequest,
    NluRouteRequest,
    NotificationSummarizeRequest,
    SwarmRequest,
    VoiceCommandRequest,
)
from .event_bus import AsyncEventBus
from .learning import LocalLearningStore
from .llm import EngineRouter
from .lora_trainer import build_lora_plan
from .mcp_bridge import McpBridge
from .memory import LocalVectorMemory
from .modules_bridge import ModulesManager
from .nlu import ConversationStore, detect_intent, detect_language
from .notifications import reader_backend_status, summarize_and_draft
from .permissions import PermissionGate
from .predictive import PredictiveContextEngine
from .swarm import KaeloxSwarm
from .voice import VoicePipeline
from .wasm_client import WasmSandboxClient


def create_app(data_dir: str | Path | None = None) -> FastAPI:
    base_dir = Path(data_dir or os.getenv("KAELOX_DATA_DIR", ".kaelox-data"))
    base_dir.mkdir(parents=True, exist_ok=True)

    event_bus = AsyncEventBus()
    router = EngineRouter()
    memory = LocalVectorMemory(base_dir / "memory.sqlite")
    learning = LocalLearningStore(base_dir / "learning.sqlite")
    conversations = ConversationStore(base_dir / "conversations.sqlite")
    permissions = PermissionGate()
    predictive = PredictiveContextEngine(base_dir / "predictive.sqlite")
    wasm_client = WasmSandboxClient()
    modules_mgr = ModulesManager(data_dir=base_dir)
    mcp = McpBridge(memory, permissions, wasm_client, ultron_worker=modules_mgr.openultron_pilot)
    voice = VoicePipeline()
    swarm = KaeloxSwarm(
        router,
        memory,
        learning,
        event_bus,
        permissions,
        predictive,
        workflows_db_path=base_dir / "workflows.sqlite",
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        stop_event = asyncio.Event()

        async def _horizon_scheduler() -> None:
            last_run_s = 0.0
            while not stop_event.is_set():
                try:
                    st = modules_mgr.horizon_radar.status()
                    sched = st.get("schedule") or {}
                    if st.get("enabled") and sched.get("enabled"):
                        interval_s = max(900, int(sched.get("interval_minutes", 1440)) * 60)
                        now_s = time.time()
                        if last_run_s == 0.0:
                            last_run_s = now_s
                        elif now_s - last_run_s >= interval_s:
                            last_run_s = now_s
                            brief = await modules_mgr.horizon_radar.generate_brief()
                            if brief.get("ok"):
                                await event_bus.publish(
                                    "module.horizon_brief.scheduled",
                                    "horizon_radar",
                                    {"language": brief["language"], "count": len(brief["items"])},
                                )
                                if sched.get("auto_speak_tts"):
                                    voice.prepare_reply("scheduled_horizon", brief["tts_script"], speak=True)
                except Exception:
                    pass
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=30.0)
                except asyncio.TimeoutError:
                    continue

        task = asyncio.create_task(_horizon_scheduler())
        try:
            yield
        finally:
            stop_event.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    app = FastAPI(
        title="Kaelox Agent & ML Layer",
        version="0.1.0",
        description="Local-first multi-agent swarm, hybrid vector memory, MCP bridge, gRPC service, voice pipeline, and LoRA learning store.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.swarm = swarm
    app.state.memory = memory
    app.state.learning = learning
    app.state.conversations = conversations
    app.state.mcp = mcp
    app.state.voice = voice
    app.state.event_bus = event_bus
    app.state.permissions = permissions
    app.state.data_dir = base_dir

    @app.get("/health")
    async def health() -> Dict[str, Any]:
        active = await router.select_active()
        return {
            "service": "kaelox-agents",
            "version": "0.1.0",
            "healthy": True,
            "engine": active.name,
            "memory_backends": memory.backends,
            "voice": {"stt": voice.stt_backend, "tts": voice.tts_backend},
            "nlu_languages": ["en", "hi", "hinglish"],
        }

    @app.get("/agents")
    async def list_agents() -> Dict[str, Any]:
        return {"agents": swarm.list_agents()}

    @app.post("/swarm/execute")
    async def execute_swarm(req: SwarmRequest):
        sid = req.session_id or "default"
        ctx = conversations.history(sid, limit=6) if req.session_id else None
        resp = await swarm.execute(req, conversation_context=ctx)
        if req.session_id:
            conversations.add_turn(sid, "user", req.prompt, language=resp.language, intent="swarm_task")
            conversations.add_turn(sid, "assistant", resp.final_answer, language=resp.language, intent="swarm_task")
        return resp

    @app.post("/nlu/route")
    async def nlu_route(req: NluRouteRequest) -> Dict[str, Any]:
        res = detect_intent(req.text, store=conversations, session_id=req.session_id)
        data = res.to_dict()
        executed_result: Optional[Dict[str, Any]] = None

        if req.auto_execute_safe and res.intent == "memory_save":
            payload = str(res.params.get("content", req.text)).strip()
            if payload:
                executed_result = memory.ingest("conversation_note", "note", payload)
        elif req.auto_execute_safe and res.intent == "memory_search":
            q = str(res.params.get("query", "Kaelox")).strip() or "Kaelox"
            hits = memory.search(q, limit=5)
            executed_result = {"query": q, "results": [h.model_dump() for h in hits]}
        elif req.auto_execute_safe and res.intent == "api_search":
            q = str(res.params.get("query", "")).strip()
            executed_result = modules_mgr.api_registry.search(query=q, limit=10)

        conversations.add_turn(req.session_id, "user", req.text, language=res.language, intent=res.intent)
        conversations.add_turn(req.session_id, "assistant", res.reply, language=res.language, intent=res.intent)
        await event_bus.publish(
            "nlu.routed",
            "kaelox-nlu",
            {"intent": res.intent, "language": res.language, "requires_confirmation": res.requires_confirmation},
        )
        data["executed_result"] = executed_result
        data["history_len"] = len(conversations.history(req.session_id, limit=100))
        return data

    @app.get("/conversation/history")
    async def conversation_history(session_id: str = Query("default"), limit: int = Query(20, ge=1, le=100)) -> Dict[str, Any]:
        return {"session_id": session_id, "turns": conversations.history(session_id, limit=limit)}

    @app.post("/conversation/clear")
    async def conversation_clear(req: ConversationClearRequest = ConversationClearRequest()) -> Dict[str, Any]:
        conversations.clear(req.session_id)
        return {"ok": True, "session_id": req.session_id}

    @app.get("/swarm/workflows")
    async def swarm_workflows() -> Dict[str, Any]:
        return {"healed_patterns": swarm.graph.healed_patterns()}

    @app.get("/predictive/suggestions")
    async def predictive_suggestions() -> Dict[str, Any]:
        return {"topic_counts": predictive.topic_counts(), "suggestions": predictive.suggest_next("")}

    @app.get("/memory/search")
    async def memory_search(q: str = Query(..., min_length=1), limit: int = Query(6, ge=1, le=20)):
        hits = memory.search(q, limit=limit)
        return {"query": q, "results": [h.model_dump() for h in hits]}

    @app.post("/memory/ingest")
    async def memory_ingest(req: MemoryIngestRequest):
        return memory.ingest(req.source, req.doc_type, req.content)

    @app.post("/memory/ingest_path")
    async def memory_ingest_path(payload: Dict[str, Any]):
        target = str(payload.get("path", "")).strip()
        if not target:
            return {"ok": False, "error": "path required"}
        return memory.ingest_path(target, max_files=int(payload.get("max_files", 25)))

    @app.get("/memory/graph")
    async def memory_graph():
        return memory.knowledge_graph()

    @app.get("/memory/brief")
    async def memory_brief(topic: str = Query(..., min_length=1)):
        return {"topic": topic, "markdown": memory.synthesize_doc(topic)}

    @app.get("/learning/stats")
    async def learning_stats():
        return learning.stats()

    @app.post("/learning/toggle")
    async def learning_toggle(payload: Dict[str, Any]):
        enabled = bool(payload.get("enabled", True))
        learning.set_enabled(enabled)
        return learning.stats()

    @app.post("/learning/feedback")
    async def learning_feedback(req: FeedbackRequest):
        return learning.record_feedback(
            req.correlation_id, req.prompt, req.original_response, req.rating, req.correction
        )

    @app.post("/learning/export")
    async def learning_export():
        return learning.export_lora_jsonl(base_dir / "lora_dataset.jsonl")

    @app.post("/learning/train_plan")
    async def learning_train_plan(payload: Dict[str, Any] = {}):
        from .contracts import ScalingProfile

        scaling = ScalingProfile(**payload["scaling"]) if payload.get("scaling") else None
        dataset_path = base_dir / "lora_dataset.jsonl"
        if not dataset_path.exists():
            learning.export_lora_jsonl(dataset_path)
        return build_lora_plan(dataset_path, scaling=scaling, base_model=str(payload.get("base_model", "Qwen/Qwen2.5-3B-Instruct")))

    @app.get("/mcp/tools")
    async def mcp_tools():
        return {"tools": mcp.list_tools()}

    @app.post("/mcp/invoke")
    async def mcp_invoke(req: McpInvokeRequest):
        return await mcp.invoke(req.tool_name, req.arguments, confirmed=req.confirmed)

    @app.post("/mcp/rpc")
    async def mcp_rpc(payload: Dict[str, Any]):
        return await mcp.handle_rpc(payload)

    @app.get("/voice/state")
    async def voice_state():
        return voice.state()

    @app.post("/voice/command")
    async def voice_command(req: VoiceCommandRequest):
        transcript = (req.text or "").strip()
        if not transcript and req.audio_path:
            tr = voice.transcribe_file(req.audio_path)
            transcript = str(tr.get("transcript", "")).strip()
        transcript = transcript or "Status check"
        intent = detect_intent(transcript, store=conversations, session_id=req.session_id)
        if intent.intent in ("voice_stop", "greeting"):
            reply_text = intent.reply
            conversations.add_turn(req.session_id, "user", transcript, language=intent.language, intent=intent.intent)
            conversations.add_turn(req.session_id, "assistant", reply_text, language=intent.language, intent=intent.intent)
            out = voice.prepare_reply(transcript, reply_text, speak=req.speak_reply)
            out["language"] = intent.language
            out["intent"] = intent.intent
            return out
        lang = detect_language(transcript)
        ctx = conversations.history(req.session_id, limit=6)
        res = await swarm.execute(
            SwarmRequest(prompt=transcript, enable_council_review=False, language=lang, session_id=req.session_id),
            conversation_context=ctx,
        )
        conversations.add_turn(req.session_id, "user", transcript, language=lang, intent=intent.intent)
        conversations.add_turn(req.session_id, "assistant", res.final_answer, language=lang, intent=intent.intent)
        out = voice.prepare_reply(transcript, res.final_answer, speak=req.speak_reply)
        out["language"] = lang
        out["intent"] = intent.intent
        return out

    @app.post("/voice/interrupt")
    async def voice_interrupt():
        return voice.interrupt()

    @app.get("/notifications/reader_status")
    async def notif_reader_status():
        return reader_backend_status()

    @app.post("/notifications/summarize")
    async def notif_summarize(req: NotificationSummarizeRequest):
        return summarize_and_draft(req.source_app, req.sender, req.body)

    @app.get("/events")
    async def recent_events(limit: int = Query(50, ge=1, le=200)):
        return {"events": event_bus.recent(limit)}

    @app.get("/permissions/audit")
    async def permissions_audit(limit: int = Query(50, ge=1, le=200)):
        return {"records": permissions.audit_log(limit)}

    # --- Optional Sandboxed Modules (live_cam, gods_eye, horizon_radar) ---
    app.state.modules = modules_mgr

    @app.get("/modules/status")
    async def modules_status():
        return modules_mgr.summary()

    @app.get("/modules/live_cam/status")
    async def live_cam_status():
        return modules_mgr.live_cam.status()

    @app.post("/modules/live_cam/config")
    async def live_cam_config(payload: Dict[str, Any]):
        return modules_mgr.live_cam.configure(
            enabled=payload.get("enabled"),
            consent_granted=payload.get("consent_granted"),
            preferred_device=payload.get("preferred_device"),
            enhancer=payload.get("enhancer"),
        )

    @app.post("/modules/live_cam/start")
    async def live_cam_start(payload: Dict[str, Any] = {}):
        res = modules_mgr.live_cam.start(
            source_image=payload.get("source_image"),
            consent_granted=payload.get("consent_granted"),
        )
        await event_bus.publish("module.live_cam", "live_cam", {"ok": res["ok"], "state": res["status"]["state"]})
        return res

    @app.post("/modules/live_cam/stop")
    async def live_cam_stop():
        res = modules_mgr.live_cam.stop()
        await event_bus.publish("module.live_cam", "live_cam", {"ok": True, "state": res["status"]["state"]})
        return res

    @app.post("/modules/live_cam/process_check")
    async def live_cam_process_check(payload: Dict[str, Any]):
        return modules_mgr.live_cam.process_single_image_check(
            str(payload.get("source_path", "")),
            str(payload.get("target_path", "")),
        )

    @app.get("/modules/gods_eye/status")
    async def gods_eye_status():
        return modules_mgr.gods_eye.status()

    @app.post("/modules/gods_eye/config")
    async def gods_eye_config(payload: Dict[str, Any]):
        return modules_mgr.gods_eye.configure(
            enabled=payload.get("enabled"),
            allow_live_public_feeds=payload.get("allow_live_public_feeds"),
            sensor_mode=payload.get("sensor_mode"),
        )

    @app.get("/modules/gods_eye/feeds")
    async def gods_eye_feeds(layers: Optional[str] = Query(None)):
        layer_list = [x.strip() for x in layers.split(",") if x.strip()] if layers else None
        return await modules_mgr.gods_eye.fetch_feeds(layers=layer_list)

    @app.get("/modules/horizon/status")
    async def horizon_status():
        return modules_mgr.horizon_radar.status()

    @app.post("/modules/horizon/config")
    async def horizon_config(payload: Dict[str, Any]):
        sched = payload.get("schedule") or {}
        return modules_mgr.horizon_radar.configure(
            enabled=payload.get("enabled"),
            default_language=payload.get("default_language"),
            allow_live_rss=payload.get("allow_live_rss"),
            schedule_enabled=payload.get("schedule_enabled", sched.get("enabled")),
            cron=payload.get("cron", sched.get("cron")),
            interval_minutes=payload.get("interval_minutes", sched.get("interval_minutes")),
            auto_speak_tts=payload.get("auto_speak_tts", sched.get("auto_speak_tts")),
        )

    @app.post("/modules/horizon/brief")
    async def horizon_brief(payload: Dict[str, Any] = {}):
        brief = await modules_mgr.horizon_radar.generate_brief(
            language=payload.get("language"),
            profiles=payload.get("profiles"),
            max_items=payload.get("max_items"),
        )
        if brief.get("ok"):
            await event_bus.publish(
                "module.horizon_brief",
                "horizon_radar",
                {"language": brief["language"], "count": len(brief["items"])},
            )
        return brief

    @app.get("/modules/horizon/last")
    async def horizon_last():
        return {
            "brief": modules_mgr.horizon_radar.last_brief,
            "history": modules_mgr.horizon_radar.brief_history,
        }

    # --- Public API Registry (allowlisted + rate-limited + local cache) ---
    @app.get("/modules/api_registry/status")
    async def api_registry_status():
        return modules_mgr.api_registry.status()

    @app.post("/modules/api_registry/config")
    async def api_registry_config(payload: Dict[str, Any]):
        st = modules_mgr.api_registry.configure(
            enabled=payload.get("enabled"),
            allow_live_calls=payload.get("allow_live_calls"),
            rate_limit_per_minute=payload.get("rate_limit_per_minute"),
            allowed_hosts=payload.get("allowed_hosts"),
        )
        await event_bus.publish(
            "module.api_registry.config",
            "api_registry",
            {"enabled": st["enabled"], "allow_live_calls": st["allow_live_calls"], "rpm": st["rate_limit_per_minute"]},
        )
        return st

    @app.get("/modules/api_registry/categories")
    async def api_registry_categories():
        return {"categories": modules_mgr.api_registry.categories()}

    @app.get("/modules/api_registry/search")
    async def api_registry_search(
        q: str = Query(""),
        category: str = Query(""),
        auth: str = Query(""),
        https_only: bool = Query(False),
        limit: int = Query(15, ge=1, le=50),
    ):
        return modules_mgr.api_registry.search(
            query=q,
            category=category,
            auth=auth,
            https_only=https_only,
            limit=limit,
        )

    @app.post("/modules/api_registry/fetch")
    async def api_registry_fetch(payload: Dict[str, Any]):
        url = str(payload.get("url", "")).strip()
        res = await modules_mgr.api_registry.fetch_proxy(url)
        await event_bus.publish(
            "module.api_registry.fetch",
            "api_registry",
            {"ok": res.get("ok"), "blocked": res.get("blocked"), "source_mode": res.get("source_mode")},
        )
        return res

    # --- RedTeam Lab (opt-in, LAB / AUTHORIZED ONLY, defensive local reviews) ---
    @app.get("/modules/redteam_lab/status")
    async def redteam_lab_status():
        return modules_mgr.redteam_lab.status()

    @app.get("/modules/redteam_lab/profiles")
    async def redteam_lab_profiles():
        return {"profiles": modules_mgr.redteam_lab.list_profiles(), "badge": "LAB / AUTHORIZED ONLY"}

    @app.post("/modules/redteam_lab/config")
    async def redteam_lab_config(payload: Dict[str, Any]):
        res = modules_mgr.redteam_lab.configure(
            enabled=payload.get("enabled"),
            authorized_confirmed=payload.get("authorized_confirmed"),
        )
        await event_bus.publish(
            "module.redteam_lab.config",
            "redteam_lab",
            {"ok": res.get("ok"), "state": res["status"]["state"]},
        )
        return res

    @app.post("/modules/redteam_lab/assess")
    async def redteam_lab_assess(payload: Dict[str, Any]):
        res = modules_mgr.redteam_lab.assess(
            target=str(payload.get("target", ".")),
            profile=str(payload.get("profile", "owasp_stride")),
            authorized_confirmed=bool(payload.get("authorized_confirmed", False)),
        )
        await event_bus.publish(
            "module.redteam_lab.assess",
            "redteam_lab",
            {"ok": res.get("ok"), "blocked": res.get("blocked"), "profile": res.get("profile")},
        )
        return res

    @app.post("/modules/redteam_lab/revoke")
    async def redteam_lab_revoke():
        res = modules_mgr.redteam_lab.revoke_authorization()
        await event_bus.publish("module.redteam_lab.revoke", "redteam_lab", {"revoked": True})
        return res

    # --- Generative UI (OpenUI-Lang-inspired streaming renderer & prompt spec) ---
    @app.get("/modules/genui/status")
    async def genui_status():
        return modules_mgr.genui.status()

    @app.post("/modules/genui/config")
    async def genui_config(payload: Dict[str, Any]):
        return modules_mgr.genui.configure(enabled=payload.get("enabled"))

    @app.get("/modules/genui/spec")
    async def genui_spec(compact: bool = Query(False)):
        return modules_mgr.genui.spec(compact=compact)

    @app.post("/modules/genui/validate")
    async def genui_validate(payload: Dict[str, Any]):
        return modules_mgr.genui.validate(str(payload.get("source", "")))

    @app.post("/modules/genui/render")
    async def genui_render(payload: Dict[str, Any] = {}):
        kind = str(payload.get("kind", "telemetry"))
        block = modules_mgr.genui.render_sample(kind, payload.get("data"))
        validation = modules_mgr.genui.validate(block)
        return {"ok": True, "kind": kind, "block": block, "validation": validation}

    @app.get("/modules/genui/stream")
    async def genui_stream(kind: str = Query("telemetry"), delay_ms: int = Query(120, ge=0, le=500)):
        import json as _json

        async def _sse():
            async for line in modules_mgr.genui.stream_lines(kind=kind, delay_s=delay_ms / 1000.0):
                yield f"data: {_json.dumps({'line': line}, ensure_ascii=False)}\n\n"
            yield "event: done\ndata: {}\n\n"

        return StreamingResponse(_sse(), media_type="text/event-stream")

    # --- OpenUltron Pilot (Skills-as-Tools & Teach-a-Task no-LLM replay) ---
    @app.get("/modules/openultron/status")
    async def openultron_status():
        return modules_mgr.openultron_pilot.status()

    @app.post("/modules/openultron/config")
    async def openultron_config(payload: Dict[str, Any]):
        st = modules_mgr.openultron_pilot.configure(
            enabled=payload.get("enabled"),
            dry_run_default=payload.get("dry_run_default"),
            require_confirmation_for_actions=payload.get("require_confirmation_for_actions"),
        )
        await event_bus.publish("module.openultron.config", "openultron_pilot", {"enabled": st["enabled"], "dry_run_default": st["dry_run_default"]})
        return st

    @app.get("/modules/openultron/skills")
    async def openultron_skills():
        return {"skills": modules_mgr.openultron_pilot.list_skills(), "local_only": True}

    @app.get("/modules/openultron/macros")
    async def openultron_macros():
        return {"macros": modules_mgr.openultron_pilot.list_macros()}

    @app.post("/modules/openultron/macros")
    async def openultron_record_macro(payload: Dict[str, Any]):
        res = modules_mgr.openultron_pilot.record_macro(
            name=str(payload.get("name", "")),
            steps=list(payload.get("steps") or []),
            description=str(payload.get("description", "")),
        )
        await event_bus.publish("module.openultron.macro_recorded", "openultron_pilot", {"ok": res.get("ok"), "blocked": res.get("blocked", False)})
        return res

    @app.post("/modules/openultron/macros/delete")
    async def openultron_delete_macro(payload: Dict[str, Any]):
        return modules_mgr.openultron_pilot.delete_macro(str(payload.get("name", "")))

    @app.post("/modules/openultron/replay")
    async def openultron_replay(payload: Dict[str, Any]):
        res = modules_mgr.openultron_pilot.replay_macro(
            name=str(payload.get("name", "")),
            dry_run=payload.get("dry_run"),
            confirmed=bool(payload.get("confirmed", False)),
        )
        await event_bus.publish("module.openultron.replay", "openultron_pilot", {"ok": res.get("ok"), "blocked": res.get("blocked", False), "dry_run": res.get("dry_run")})
        return res

    @app.post("/modules/openultron/tool_chain")
    async def openultron_tool_chain(payload: Dict[str, Any]):
        res = modules_mgr.openultron_pilot.execute_tool_chain(
            steps=list(payload.get("steps") or []),
            dry_run=payload.get("dry_run"),
            confirmed=bool(payload.get("confirmed", False)),
        )
        await event_bus.publish("module.openultron.tool_chain", "openultron_pilot", {"ok": res.get("ok"), "blocked": res.get("blocked", False), "steps": len(res.get("tool_results") or [])})
        return res

    # --- TradingAgents (isolated research/risk/analysis only — ZERO live trades) ---
    @app.get("/modules/trading_agents/status")
    async def trading_agents_status():
        return modules_mgr.trading_agents.status()

    @app.post("/modules/trading_agents/config")
    async def trading_agents_config(payload: Dict[str, Any]):
        res = modules_mgr.trading_agents.configure(
            enabled=payload.get("enabled"),
            allow_live_market_data=payload.get("allow_live_market_data"),
            encrypted_emergency_backup_enabled=payload.get("encrypted_emergency_backup_enabled"),
            max_debate_rounds=payload.get("max_debate_rounds"),
            live_trading_enabled=payload.get("live_trading_enabled"),
        )
        await event_bus.publish("module.trading_agents.config", "trading_agents", {"ok": res.get("ok"), "blocked": res.get("blocked", False)})
        return res

    @app.post("/modules/trading_agents/analyze")
    async def trading_agents_analyze(payload: Dict[str, Any] = {}):
        res = await modules_mgr.trading_agents.analyze(
            ticker=str(payload.get("ticker", "NVDA")),
            horizon=str(payload.get("horizon", "swing")),
            debate_rounds=payload.get("debate_rounds"),
            action=str(payload.get("action", "research")),
        )
        await event_bus.publish("module.trading_agents.analyze", "trading_agents", {"ok": res.get("ok"), "blocked": res.get("blocked", False), "ticker": res.get("ticker")})
        return res

    @app.get("/modules/trading_agents/history")
    async def trading_agents_history():
        return {"history": modules_mgr.trading_agents.history, "research_only": True, "live_trading_enabled": False}

    @app.post("/modules/trading_agents/order_block_check")
    async def trading_agents_order_block_check(payload: Dict[str, Any] = {}):
        res = modules_mgr.trading_agents.check_action_safety(str(payload.get("action", "place_order")))
        await event_bus.publish("module.trading_agents.order_blocked", "trading_agents", {"blocked": res.get("blocked", False)})
        return res

    @app.post("/modules/trading_agents/backup")
    async def trading_agents_backup(payload: Dict[str, Any] = {}):
        res = modules_mgr.trading_agents.export_encrypted_backup(passphrase=str(payload.get("passphrase", "")))
        await event_bus.publish("module.trading_agents.backup", "trading_agents", {"ok": res.get("ok"), "blocked": res.get("blocked", False), "cloud_uploaded": False})
        return res

    return app


app = create_app()
