"""Multi-Agent Swarm combining:
- OpenJarvis AgentRegistry & EventBus patterns
- DEWARAJ/jarvis-ai-assistant Specialist Agents, Council Reviews & 3-tier Permissions
- microsoft/JARVIS (HuggingGPT) 4-stage Task Planning -> Selection -> Execution -> Synthesis
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from .contracts import (
    AgentNode,
    CouncilVerdict,
    PermissionTier,
    ReasoningStep,
    SwarmRequest,
    SwarmResponse,
)
from .event_bus import AsyncEventBus
from .learning import LocalLearningStore
from .llm import EngineRouter
from .memory import LocalVectorMemory
from .multimodal import summarize_attachments
from .neural_graph import SelfHealingNeuralGraph
from .nlu import detect_language, language_system_hint
from .permissions import PermissionGate
from .predictive import PredictiveContextEngine
from .registry import AgentRegistry
from .security_scanner import scan_untrusted_text


@dataclass(frozen=True)
class SpecialistProfile:
    role: str
    display_name: str
    description: str
    system_prompt: str
    default_tier: PermissionTier = PermissionTier.ALLOWED
    idempotent: bool = True


SPECIALISTS: Dict[str, SpecialistProfile] = {
    "planner": SpecialistProfile(
        role="planner",
        display_name="Planner",
        description="Decomposes requests into acyclic task DAGs with explicit dependencies.",
        system_prompt="You are Kaelox Planner. Produce concise, ordered execution steps.",
    ),
    "coder": SpecialistProfile(
        role="coder",
        display_name="Coder",
        description="Generates, reviews, and validates code and Wasmtime workflows locally.",
        system_prompt="You are Kaelox Coder. Prioritize clean, memory-safe, testable code.",
        default_tier=PermissionTier.CONFIRM_REQUIRED,
    ),
    "security_auditor": SpecialistProfile(
        role="security_auditor",
        display_name="Security Auditor",
        description="Performs defensive-only threat modeling, secret checks, and hardening audits.",
        system_prompt="You are Kaelox Security Auditor. Evaluate risk defensively with remediations.",
    ),
    "memory_curator": SpecialistProfile(
        role="memory_curator",
        display_name="Memory Curator",
        description="Retrieves offline vector memories and maintains the local Knowledge Graph.",
        system_prompt="You are Kaelox Memory Curator. Ground answers in verified local context.",
    ),
    "comm_manager": SpecialistProfile(
        role="comm_manager",
        display_name="Comm Manager",
        description="Summarizes notifications/messages and prepares confirmation-gated reply drafts.",
        system_prompt="You are Kaelox Comm Manager. Never send replies without user approval.",
        default_tier=PermissionTier.CONFIRM_REQUIRED,
        idempotent=False,
    ),
    "research_analyst": SpecialistProfile(
        role="research_analyst",
        display_name="Research Analyst",
        description="Synthesizes multi-source findings, trade-offs, and architecture comparisons.",
        system_prompt="You are Kaelox Research Analyst. Compare evidence concisely with confidence.",
    ),
}

for _role, _prof in SPECIALISTS.items():
    AgentRegistry.register_value(_role, _prof)


class KaeloxSwarm:
    def __init__(
        self,
        router: EngineRouter,
        memory: LocalVectorMemory,
        learning: LocalLearningStore,
        event_bus: AsyncEventBus,
        permissions: PermissionGate,
        predictive: PredictiveContextEngine,
        workflows_db_path: str | object = ":memory:",
    ) -> None:
        self.router = router
        self.memory = memory
        self.learning = learning
        self.event_bus = event_bus
        self.permissions = permissions
        self.predictive = predictive
        self.graph = SelfHealingNeuralGraph(db_path=str(workflows_db_path))

    def list_agents(self) -> List[Dict[str, Any]]:
        return [
            {
                "role": p.role,
                "display_name": p.display_name,
                "description": p.description,
                "default_tier": p.default_tier.value,
                "idempotent": p.idempotent,
            }
            for p in SPECIALISTS.values()
        ]

    def plan_dag(self, prompt: str) -> List[AgentNode]:
        """Stage 1 (HuggingGPT): decompose intent into structured DAG tasks."""
        low = prompt.lower()
        nodes: List[AgentNode] = [
            AgentNode(
                id="node-t1",
                task_id="t1",
                agent_role="memory_curator",
                description="Retrieve relevant offline vector memories & KG context",
                depends_on=[],
                idempotent=True,
                permission_tier=PermissionTier.ALLOWED,
            ),
            AgentNode(
                id="node-t2",
                task_id="t2",
                agent_role="planner",
                description="Decompose user goal into executable specialist plan",
                depends_on=["t1"],
                idempotent=True,
                permission_tier=PermissionTier.ALLOWED,
            ),
        ]
        synth_deps = ["t2"]

        if any(k in low for k in ("code", "build", "rust", "python", "bug", "test", "wasm", "api", "refactor", "banao", "likho", "कोड")):
            nodes.append(
                AgentNode(
                    id="node-t3",
                    task_id="t3",
                    agent_role="coder",
                    description="Design implementation or review patch locally",
                    depends_on=["t2"],
                    idempotent=True,
                    permission_tier=PermissionTier.ALLOWED,
                )
            )
            synth_deps.append("t3")
        if any(k in low for k in ("security", "audit", "vuln", "secret", "vault", "harden", "threat", "suraksha", "सुरक्षा", "ऑडिट")):
            nodes.append(
                AgentNode(
                    id="node-t4",
                    task_id="t4",
                    agent_role="security_auditor",
                    description="Defensive security review & hardening check",
                    depends_on=["t2"],
                    idempotent=True,
                    permission_tier=PermissionTier.ALLOWED,
                )
            )
            synth_deps.append("t4")
        if any(k in low for k in ("reply", "message", "email", "call", "notify", "draft", "bhejo", "sandesh", "संदेश")):
            nodes.append(
                AgentNode(
                    id="node-t5",
                    task_id="t5",
                    agent_role="comm_manager",
                    description="Draft reply for explicit user confirmation (never auto-sends)",
                    depends_on=["t2"],
                    idempotent=False,
                    permission_tier=PermissionTier.CONFIRM_REQUIRED,
                )
            )
            synth_deps.append("t5")

        nodes.append(
            AgentNode(
                id="node-t6",
                task_id="t6",
                agent_role="research_analyst",
                description="Synthesize multi-agent outputs into final brief",
                depends_on=synth_deps,
                idempotent=True,
                permission_tier=PermissionTier.ALLOWED,
            )
        )
        return nodes

    async def execute(self, req: SwarmRequest, conversation_context: Optional[List[Dict[str, Any]]] = None) -> SwarmResponse:
        t0 = time.perf_counter()
        cid = req.correlation_id or str(uuid.uuid4())
        lang = req.language or detect_language(req.prompt)
        lang_hint = language_system_hint(lang)
        scan = scan_untrusted_text(req.prompt)
        warnings = scan["injection_warnings"] + scan["secret_findings"]

        await self.event_bus.publish(
            "swarm.start",
            "kaelox-swarm",
            {"prompt_len": len(req.prompt), "attachments": len(req.attachments), "language": lang},
            correlation_id=cid,
        )

        nodes = self.plan_dag(req.prompt)
        reasoning: List[ReasoningStep] = []
        engine_used = "local_synthesizer"
        model_used = "kaelox-offline-router"
        mem_hits = self.memory.search(req.prompt, limit=3)

        history_snippet = ""
        if conversation_context:
            recent_turns = conversation_context[-4:]
            history_snippet = "\nConversation context:\n" + "\n".join(
                f"- {t.get('role', 'user')}: {str(t.get('content', ''))[:140]}" for t in recent_turns
            )

        async def run_node(node: AgentNode, upstream: Dict[str, str], is_retry: bool) -> str:
            nonlocal engine_used, model_used
            if req.simulate_failure_role and node.agent_role == req.simulate_failure_role and not is_retry:
                raise RuntimeError(f"Simulated transient failure in {node.agent_role}")

            prof = SPECIALISTS[node.agent_role]
            self.permissions.check(f"{node.agent_role}:{node.task_id}", node.permission_tier, confirmed=True)

            if node.agent_role == "memory_curator":
                if mem_hits:
                    obs = f"Matched {len(mem_hits)} local docs: " + ", ".join(h.source for h in mem_hits)
                else:
                    obs = "No strong local vector match; continuing with clean context."
            elif node.agent_role == "security_auditor":
                obs = (
                    f"Prompt-injection/secret scan completed: {len(warnings)} warnings."
                    if warnings
                    else "Clean defensive scan: no prompt-injection or secret patterns detected."
                )
            else:
                ctx_text = "\n".join(f"- {k}: {v[:180]}" for k, v in upstream.items())
                full_prompt = f"User goal: {req.prompt}{history_snippet}\nUpstream context:\n{ctx_text}"
                if req.attachments:
                    mm = summarize_attachments(req.attachments)
                    full_prompt += "\nLocal multimodal attachments:\n" + "\n".join(
                        f"- {item.get('summary', item.get('ref'))}" for item in mm
                    )
                sys_prompt = f"{prof.system_prompt}\n{lang_hint}"
                res = await self.router.generate_with_fallback(
                    full_prompt, system=sys_prompt, scaling=req.scaling_hint
                )
                engine_used = res["engine"]
                model_used = res["model"]
                obs = res["text"]

            reasoning.append(
                ReasoningStep(
                    step_id=node.task_id,
                    agent=prof.display_name,
                    thought=f"Handling '{node.description}'" + (" (fallback recovery)" if is_retry else ""),
                    action=f"invoke:{node.agent_role}",
                    observation=obs[:260],
                )
            )
            return obs

        max_parallel = req.scaling_hint.max_parallel_agents if req.scaling_hint else 3
        executed_nodes, outputs, healed_events = await self.graph.execute_dag(
            nodes,
            run_node,
            allow_auto_heal=req.allow_auto_heal,
            max_parallel=max_parallel,
        )

        # Council review adapted from DEWARAJ/jarvis-ai-assistant
        council: List[CouncilVerdict] = []
        if req.enable_council_review:
            sec_ok = len(warnings) == 0
            council.append(
                CouncilVerdict(
                    reviewer_agent="Security Auditor",
                    approved=sec_ok,
                    risk_level="low" if sec_ok else "medium",
                    notes="Cleared defensive checks." if sec_ok else "; ".join(warnings),
                )
            )
            council.append(
                CouncilVerdict(
                    reviewer_agent="Planner",
                    approved=all(n.status in ("completed", "healed") for n in executed_nodes),
                    risk_level="low",
                    notes=f"Executed {len(executed_nodes)} DAG nodes ({len(healed_events)} self-healed).",
                )
            )

        final_summary_parts = [outputs.get("t6", "Task completed.")]
        if mem_hits:
            sources = ", ".join(h.source for h in mem_hits)
            final_summary_parts.append(f"\n\nLocal Memory Citations: {sources}")
        if healed_events:
            final_summary_parts.append("\n\nSelf-Healed Steps:\n- " + "\n- ".join(healed_events))
        final_answer = "".join(final_summary_parts)

        total_ms = round((time.perf_counter() - t0) * 1000, 2)
        self.learning.record_trace(
            correlation_id=cid,
            prompt=req.prompt,
            response=final_answer,
            engine=engine_used,
            latency_ms=total_ms,
            healed_count=len(healed_events),
        )
        predicted = self.predictive.suggest_next(req.prompt)

        await self.event_bus.publish(
            "swarm.complete",
            "kaelox-swarm",
            {"engine": engine_used, "latency_ms": total_ms, "healed": len(healed_events)},
            correlation_id=cid,
        )

        return SwarmResponse(
            correlation_id=cid,
            final_answer=final_answer,
            engine_used=engine_used,
            model_used=model_used,
            graph_nodes=executed_nodes,
            reasoning_chain=reasoning,
            council_reviews=council,
            healed_events=healed_events,
            predicted_next_actions=predicted,
            security_warnings=warnings,
            total_latency_ms=total_ms,
            language=lang,
        )
