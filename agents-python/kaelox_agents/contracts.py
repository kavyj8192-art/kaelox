"""Strongly typed Pydantic v2 contracts mirroring proto/kaelox.proto."""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class PermissionTier(str, Enum):
    ALLOWED = "allowed"
    CONFIRM_REQUIRED = "confirm_required"
    EXPLICIT_HIGH_IMPACT = "explicit_high_impact"


class ScalingProfile(BaseModel):
    tier: str = "balanced"
    context_window: int = 8192
    quantization: str = "Q4_K_M"
    gpu_layers: int = 0
    max_parallel_agents: int = 3
    recommended_model: str = "qwen2.5:7b-instruct-q4_K_M"
    rationale: str = "Default local profile"


class AgentNode(BaseModel):
    id: str
    task_id: str
    agent_role: str
    description: str
    depends_on: List[str] = Field(default_factory=list)
    status: str = "pending"
    attempt: int = 1
    idempotent: bool = True
    permission_tier: PermissionTier = PermissionTier.ALLOWED
    output_summary: str = ""
    fallback_strategy: str = ""
    latency_ms: float = 0.0


class ReasoningStep(BaseModel):
    step_id: str
    agent: str
    thought: str
    action: str
    observation: str


class CouncilVerdict(BaseModel):
    reviewer_agent: str
    approved: bool
    risk_level: str
    notes: str


class SwarmRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=16000)
    correlation_id: Optional[str] = None
    attachments: List[str] = Field(default_factory=list)
    enable_council_review: bool = True
    allow_auto_heal: bool = True
    simulate_failure_role: Optional[str] = None
    scaling_hint: Optional[ScalingProfile] = None
    language: Optional[str] = None
    session_id: Optional[str] = None


class SwarmResponse(BaseModel):
    correlation_id: str
    final_answer: str
    engine_used: str
    model_used: str
    graph_nodes: List[AgentNode]
    reasoning_chain: List[ReasoningStep]
    council_reviews: List[CouncilVerdict]
    healed_events: List[str]
    predicted_next_actions: List[str]
    security_warnings: List[str] = Field(default_factory=list)
    total_latency_ms: float
    language: str = "en"


class MemoryIngestRequest(BaseModel):
    source: str
    doc_type: str = "note"  # doc | chat | note | code
    content: str = Field(..., min_length=1)
    metadata: Dict[str, str] = Field(default_factory=dict)


class MemorySearchResult(BaseModel):
    id: str
    source: str
    doc_type: str
    snippet: str
    score: float
    retrieval_mode: str = "hybrid_rrf"


class FeedbackRequest(BaseModel):
    correlation_id: str
    prompt: str
    original_response: str
    rating: int = Field(..., ge=1, le=5)
    correction: Optional[str] = None


class McpInvokeRequest(BaseModel):
    tool_name: str
    arguments: Dict[str, Any] = Field(default_factory=dict)
    confirmed: bool = False


class VoiceCommandRequest(BaseModel):
    text: Optional[str] = None
    audio_path: Optional[str] = None
    wake_word_triggered: bool = False
    speak_reply: bool = True
    session_id: str = "default"


class NotificationSummarizeRequest(BaseModel):
    source_app: str
    sender: str
    body: str


class NluRouteRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000)
    session_id: str = "default"
    auto_execute_safe: bool = True


class ConversationClearRequest(BaseModel):
    session_id: str = "default"
