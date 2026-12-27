"""Real async gRPC server generated from proto/kaelox.proto (KaeloxSwarmService)."""

from __future__ import annotations

import asyncio
import logging
from typing import Optional

import grpc

from .contracts import PermissionTier, SwarmRequest
from .modules_bridge import ModulesManager
from .proto import kaelox_pb2, kaelox_pb2_grpc
from .swarm import KaeloxSwarm
from .voice import VoicePipeline

log = logging.getLogger("kaelox.grpc")

_TIER_MAP = {
    PermissionTier.ALLOWED: kaelox_pb2.PERMISSION_TIER_ALLOWED,
    PermissionTier.CONFIRM_REQUIRED: kaelox_pb2.PERMISSION_TIER_CONFIRM_REQUIRED,
    PermissionTier.EXPLICIT_HIGH_IMPACT: kaelox_pb2.PERMISSION_TIER_EXPLICIT_HIGH_IMPACT,
}

_MOD_STATE_MAP = {
    "OFF": kaelox_pb2.MODULE_STATE_OFF,
    "IDLE": kaelox_pb2.MODULE_STATE_IDLE,
    "ONLINE": kaelox_pb2.MODULE_STATE_ONLINE,
    "ERROR": kaelox_pb2.MODULE_STATE_ERROR,
}


class KaeloxSwarmServicer(kaelox_pb2_grpc.KaeloxSwarmServiceServicer):
    def __init__(
        self,
        swarm: KaeloxSwarm,
        voice: VoicePipeline,
        modules: Optional[ModulesManager] = None,
    ) -> None:
        self.swarm = swarm
        self.voice = voice
        self.modules = modules or ModulesManager()

    async def ExecuteSwarm(self, request: kaelox_pb2.SwarmRequest, context: grpc.aio.ServicerContext):
        req = SwarmRequest(
            prompt=request.prompt,
            correlation_id=request.correlation_id or None,
            attachments=list(request.attachments),
            enable_council_review=request.enable_council_review,
            allow_auto_heal=request.allow_auto_heal,
        )
        res = await self.swarm.execute(req)
        return kaelox_pb2.SwarmResponse(
            correlation_id=res.correlation_id,
            final_answer=res.final_answer,
            engine_used=res.engine_used,
            model_used=res.model_used,
            graph_nodes=[
                kaelox_pb2.AgentNode(
                    id=n.id,
                    task_id=n.task_id,
                    agent_role=n.agent_role,
                    description=n.description,
                    depends_on=n.depends_on,
                    status=n.status,
                    attempt=n.attempt,
                    idempotent=n.idempotent,
                    permission_tier=_TIER_MAP.get(n.permission_tier, kaelox_pb2.PERMISSION_TIER_ALLOWED),
                    output_summary=n.output_summary,
                    fallback_strategy=n.fallback_strategy,
                    latency_ms=n.latency_ms,
                )
                for n in res.graph_nodes
            ],
            reasoning_chain=[
                kaelox_pb2.ReasoningStep(
                    step_id=s.step_id,
                    agent=s.agent,
                    thought=s.thought,
                    action=s.action,
                    observation=s.observation,
                )
                for s in res.reasoning_chain
            ],
            council_reviews=[
                kaelox_pb2.CouncilVerdict(
                    reviewer_agent=c.reviewer_agent,
                    approved=c.approved,
                    risk_level=c.risk_level,
                    notes=c.notes,
                )
                for c in res.council_reviews
            ],
            healed_events=res.healed_events,
            predicted_next_actions=res.predicted_next_actions,
            total_latency_ms=res.total_latency_ms,
        )

    async def GetVoiceState(self, request: kaelox_pb2.HealthStatus, context: grpc.aio.ServicerContext):
        st = self.voice.state()
        return kaelox_pb2.VoiceState(
            mode=str(st["mode"]),
            stt_backend=str(st["stt_backend"]),
            tts_backend=str(st["tts_backend"]),
            wake_word_enabled=bool(st["wake_word_enabled"]),
            wake_word=str(st["wake_word"]),
            interrupted=bool(st["interrupted"]),
            last_transcript=str(st["last_transcript"]),
        )

    async def GetModulesStatus(self, request: kaelox_pb2.HealthStatus, context: grpc.aio.ServicerContext):
        statuses = self.modules.statuses()
        return kaelox_pb2.ModulesStatusList(
            modules=[
                kaelox_pb2.ModuleStatus(
                    name=str(m["name"]),
                    enabled=bool(m["enabled"]),
                    state=_MOD_STATE_MAP.get(str(m["state"]), kaelox_pb2.MODULE_STATE_OFF),
                    device=str(m.get("device", "")),
                    vram_used_mb=int(m.get("vram_used_mb", 0)),
                    vram_budget_mb=int(m.get("vram_budget_mb", 0)),
                    detail=str(m.get("detail", "")),
                    last_error=str(m.get("last_error", "")),
                    local_only=bool(m.get("local_only", True)),
                )
                for m in statuses
            ]
        )

    async def GetGodsEyeFeed(self, request: kaelox_pb2.GodsEyeRequest, context: grpc.aio.ServicerContext):
        layers = list(request.layers) if request.layers else None
        feed = await self.modules.gods_eye.fetch_feeds(layers=layers)
        return kaelox_pb2.GodsEyeResponse(
            source_mode=str(feed["source_mode"]),
            timestamp_ms=int(feed["timestamp_ms"]),
            features=[
                kaelox_pb2.GodsEyeFeature(
                    id=str(f["id"]),
                    layer=str(f["layer"]),
                    label=str(f["label"]),
                    lat=float(f["lat"]),
                    lon=float(f["lon"]),
                    alt_km=float(f["alt_km"]),
                    severity=str(f["severity"]),
                    summary=str(f["summary"]),
                )
                for f in feed["features"]
            ],
        )

    async def GenerateHorizonBrief(self, request: kaelox_pb2.HorizonBriefRequest, context: grpc.aio.ServicerContext):
        brief = await self.modules.horizon_radar.generate_brief(
            language=request.language or None,
            profiles=list(request.profiles) if request.profiles else None,
            max_items=request.max_items or None,
        )
        return kaelox_pb2.HorizonBriefResponse(
            language=str(brief.get("language", "en")),
            headline=str(brief.get("headline", "")),
            markdown=str(brief.get("markdown", "")),
            tts_script=str(brief.get("tts_script", "")),
            source_mode=str(brief.get("source_mode", "offline_fallback")),
            generated_at_ms=int(brief.get("generated_at_ms", 0)),
            items=[
                kaelox_pb2.HorizonItem(
                    id=str(i["id"]),
                    profile=str(i["profile"]),
                    title=str(i["title"]),
                    summary=str(i["summary"]),
                    source=str(i["source"]),
                    score=float(i["score"]),
                    url=str(i["url"]),
                )
                for i in brief.get("items", [])
            ],
        )


async def start_grpc_server(
    swarm: KaeloxSwarm,
    voice: VoicePipeline,
    host: str = "127.0.0.1",
    port: int = 50051,
    modules: Optional[ModulesManager] = None,
) -> grpc.aio.Server:
    server = grpc.aio.server()
    kaelox_pb2_grpc.add_KaeloxSwarmServiceServicer_to_server(
        KaeloxSwarmServicer(swarm, voice, modules=modules), server
    )
    server.add_insecure_port(f"{host}:{port}")
    await server.start()
    log.info("Kaelox gRPC server listening on %s:%d", host, port)
    return server


def run_standalone_grpc(port: int = 50051) -> None:
    from .main import create_app

    app = create_app()

    async def _main() -> None:
        srv: Optional[grpc.aio.Server] = await start_grpc_server(
            app.state.swarm, app.state.voice, port=port, modules=app.state.modules
        )
        await srv.wait_for_termination()

    asyncio.run(_main())
