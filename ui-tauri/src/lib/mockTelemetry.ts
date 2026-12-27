import type { HealthStatus, KaeloxEvent, SwarmResponse, TelemetrySnapshot } from "../types";

/**
 * Generates smooth, realistic local telemetry fallback when the Rust daemon (:7420)
 * is not currently reachable so the cockpit HUD stays lively and responsive.
 */
export function createMockTelemetry(prev?: TelemetrySnapshot | null, tick = 0): TelemetrySnapshot {
  const wave = Math.sin(tick * 0.45);
  const wave2 = Math.cos(tick * 0.31);
  const baseCpu = prev?.cpu_percent ?? 22.4;
  const cpu = Math.max(8, Math.min(78, baseCpu * 0.6 + (24 + wave * 9 + wave2 * 4) * 0.4));
  const ramTotal = 16384;
  const ramUsed = Math.round(6240 + Math.sin(tick * 0.2) * 320);
  const temp = Math.max(38, Math.min(74, 48.5 + wave * 3.8));

  return {
    timestamp_ms: Date.now(),
    cpu_percent: Number(cpu.toFixed(1)),
    cpu_cores: 8,
    ram_used_mb: ramUsed,
    ram_total_mb: ramTotal,
    gpu_available: false,
    gpu_name: "CPU Mode (nvidia-smi unavailable)",
    gpu_util_percent: 0,
    vram_used_mb: 0,
    vram_total_mb: 0,
    thermal_celsius: Number(temp.toFixed(1)),
    monitor_backend: "simulated_fallback",
    process_count: 142,
    load_avg_1m: Number((0.85 + Math.abs(wave) * 0.6).toFixed(2)),
    scaling: {
      tier: "balanced",
      context_window: 8192,
      quantization: "Q4_K_M",
      gpu_layers: 0,
      max_parallel_agents: 4,
      recommended_model: "qwen2.5:7b-instruct-q4_K_M",
      rationale: "Backend offline — displaying smooth simulated telemetry profile.",
    },
  };
}

export function createMockHealth(uptimeSecs: number): HealthStatus {
  return {
    service: "kaelox-core (simulated)",
    version: "0.1.0",
    healthy: false,
    uptime_secs: uptimeSecs,
    subsystems: {
      python_agents: "standby (start :7421)",
      grpc_ipc: "kaelox.sock / :50051 standby",
      monitor: "simulated_fallback",
      vault: "locked",
      sandbox: "wasmtime_ready",
      p2p: "local_only",
    },
  };
}

export function createMockSwarmResponse(prompt: string, simulateHeal = false): SwarmResponse {
  const cid = `sim-${Date.now().toString(36)}`;
  const now = Date.now();
  return {
    correlation_id: cid,
    final_answer:
      `Executed in local UI preview mode (backend daemon :7420 offline).\n` +
      `Command received: "${prompt}"\n\n` +
      `Start ./scripts/dev.sh to route live inference through the Rust Core daemon, Python 6-agent swarm, Wasmtime sandbox, and vector memory.`,
    engine_used: "hud_preview_fallback",
    model_used: "kaelox-sim (Q4_K_M)",
    graph_nodes: [
      {
        id: `${cid}-1`,
        task_id: "t1",
        agent_role: "memory_curator",
        description: "Scan local vector index",
        depends_on: [],
        status: "completed",
        attempt: 1,
        idempotent: true,
        permission_tier: "allowed",
        output_summary: "Indexed docs verified in preview buffer.",
        fallback_strategy: "",
        latency_ms: 14,
      },
      {
        id: `${cid}-2`,
        task_id: "t2",
        agent_role: "planner",
        description: "Decompose request into DAG",
        depends_on: ["t1"],
        status: "completed",
        attempt: 1,
        idempotent: true,
        permission_tier: "allowed",
        output_summary: "Synthesized 4-stage execution graph.",
        fallback_strategy: "",
        latency_ms: 21,
      },
      {
        id: `${cid}-3`,
        task_id: "t3",
        agent_role: "coder",
        description: "Prepare code / tool invocation",
        depends_on: ["t2"],
        status: simulateHeal ? "healed" : "completed",
        attempt: simulateHeal ? 2 : 1,
        idempotent: true,
        permission_tier: "confirm_required",
        output_summary: simulateHeal
          ? "Auto-healed after transient fault via compact_context_and_retry."
          : "Prepared safe read-only execution plan.",
        fallback_strategy: simulateHeal ? "compact_context_and_retry" : "",
        latency_ms: simulateHeal ? 68 : 29,
      },
      {
        id: `${cid}-4`,
        task_id: "t4",
        agent_role: "security_auditor",
        description: "Verify zero-cloud & safety tier",
        depends_on: ["t2"],
        status: "completed",
        attempt: 1,
        idempotent: true,
        permission_tier: "allowed",
        output_summary: "0 prompt-injection markers; 0 secrets exposed.",
        fallback_strategy: "",
        latency_ms: 18,
      },
      {
        id: `${cid}-5`,
        task_id: "t6",
        agent_role: "research_analyst",
        description: "Synthesize council response",
        depends_on: ["t3", "t4"],
        status: "completed",
        attempt: 1,
        idempotent: true,
        permission_tier: "allowed",
        output_summary: "Final response assembled cleanly.",
        fallback_strategy: "",
        latency_ms: 24,
      },
    ],
    reasoning_chain: [
      {
        step_id: "s1",
        agent: "Memory Curator",
        thought: "Checking local offline context for matching architecture notes.",
        action: "memory.hybrid_rrf_search",
        observation: "Retrieved local cockpit spec (preview buffer).",
      },
      {
        step_id: "s2",
        agent: "Planner",
        thought: "Routing task across specialist nodes with safety gate verification.",
        action: "dag.plan_waves",
        observation: "3 parallelizable waves constructed.",
      },
      {
        step_id: "s3",
        agent: "Security Auditor",
        thought: "Scanning command text for credentials or injection patterns.",
        action: "security.scan_prompt",
        observation: "Clean — local-only policy satisfied.",
      },
    ],
    council_reviews: [
      {
        reviewer_agent: "Security Auditor",
        approved: true,
        risk_level: "low",
        notes: "No external egress or unsafe side effects detected.",
      },
      {
        reviewer_agent: "Planner",
        approved: true,
        risk_level: "low",
        notes: simulateHeal ? "Recovered cleanly via self-healing fallback." : "Execution plan verified.",
      },
    ],
    healed_events: simulateHeal
      ? ["Node t3 (coder) recovered via fallback strategy: compact_context_and_retry"]
      : [],
    predicted_next_actions: [
      "audit local workspace",
      "search memory: Wasmtime",
      "run system status",
    ],
    security_warnings: [],
    total_latency_ms: now % 2 === 0 ? 112.4 : 124.8,
  };
}

export function createSeedEvents(): KaeloxEvent[] {
  const now = Date.now();
  return [
    {
      id: "seed-1",
      correlation_id: "boot",
      topic: "hud.initialized",
      source: "kaelox-hud",
      severity: "info",
      timestamp_ms: now - 4200,
      payload: { theme: "electric-obsidian", voice_ready: true },
    },
    {
      id: "seed-2",
      correlation_id: "boot",
      topic: "security.policy",
      source: "kaelox-guard",
      severity: "security",
      timestamp_ms: now - 2800,
      payload: { egress: "local-only", vault: "AES-256-GCM" },
    },
  ];
}
