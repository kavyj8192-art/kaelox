export interface ScalingProfile {
  tier: string;
  context_window: number;
  quantization: string;
  gpu_layers: number;
  max_parallel_agents: number;
  recommended_model: string;
  rationale: string;
}

export interface TelemetrySnapshot {
  timestamp_ms: number;
  cpu_percent: number;
  cpu_cores: number;
  ram_used_mb: number;
  ram_total_mb: number;
  gpu_available: boolean;
  gpu_name: string;
  gpu_util_percent: number;
  vram_used_mb: number;
  vram_total_mb: number;
  thermal_celsius: number;
  monitor_backend: string;
  process_count: number;
  load_avg_1m: number;
  scaling: ScalingProfile;
}

export interface HealthStatus {
  service: string;
  version: string;
  healthy: boolean;
  uptime_secs: number;
  subsystems: Record<string, string>;
}

export interface KaeloxEvent {
  id: string;
  correlation_id: string;
  topic: string;
  source: string;
  severity: "debug" | "info" | "warn" | "error" | "security";
  timestamp_ms: number;
  payload: Record<string, unknown>;
}

export interface AgentNode {
  id: string;
  task_id: string;
  agent_role: string;
  description: string;
  depends_on: string[];
  status: string;
  attempt: number;
  idempotent: boolean;
  permission_tier: string;
  output_summary: string;
  fallback_strategy: string;
  latency_ms: number;
}

export interface ReasoningStep {
  step_id: string;
  agent: string;
  thought: string;
  action: string;
  observation: string;
}

export interface CouncilVerdict {
  reviewer_agent: string;
  approved: boolean;
  risk_level: string;
  notes: string;
}

export interface SwarmResponse {
  correlation_id: string;
  final_answer: string;
  engine_used: string;
  model_used: string;
  graph_nodes: AgentNode[];
  reasoning_chain: ReasoningStep[];
  council_reviews: CouncilVerdict[];
  healed_events: string[];
  predicted_next_actions: string[];
  security_warnings: string[];
  total_latency_ms: number;
}

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  secret_count: number;
  cipher: string;
  kdf: string;
}

export interface VaultEntry {
  key: string;
  category: string;
  updated_at_ms: number;
  masked_preview: string;
}

export interface MemoryResult {
  id: string;
  source: string;
  doc_type: string;
  snippet: string;
  score: number;
  retrieval_mode: string;
}

export interface KnowledgeGraphData {
  backends: string[];
  document_count: number;
  nodes: { id: string; kind: string }[];
  edges: { source: string; target: string; relation: string }[];
}

export interface SecurityFinding {
  id: string;
  severity: string;
  category: string;
  target: string;
  summary: string;
  remediation: string;
}

export interface AuditReport {
  timestamp_ms: number;
  scope: string;
  checks_run: number;
  score: number;
  findings: SecurityFinding[];
}

export interface ProcessMetric {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_mb: number;
  status: string;
}

export interface SystemMonitorReport {
  timestamp_ms: number;
  backend: string;
  ebpf_available: boolean;
  ebpf_reason: string;
  top_processes: ProcessMetric[];
  network_interfaces: { interface: string; rx_bytes: number; tx_bytes: number }[];
  anomaly_alerts: string[];
}

export interface NotificationItem {
  id: string;
  source_app: string;
  sender: string;
  summary: string;
  raw_preview: string;
  drafted_reply: string | null;
  permission_tier: string;
  status: string;
  received_at_ms: number;
}

export interface WasmPlugin {
  name: string;
  file: string;
  kind: string;
  source: string | null;
}

export interface WasmResult {
  plugin_name: string;
  valid: boolean;
  executed: boolean;
  return_value: number | null;
  fuel_consumed: number;
  memory_peak_bytes: number;
  sha256_hex: string;
  error: string | null;
}

export interface McpTool {
  name: string;
  description: string;
  permission_tier: string;
  input_schema: Record<string, unknown>;
}

export interface VoiceState {
  mode: string;
  stt_backend: string;
  tts_backend: string;
  wake_word_enabled: boolean;
  wake_word: string;
  interrupted: boolean;
  last_transcript: string;
  last_reply?: string;
}

export interface P2pStatus {
  local_peer_id: string;
  enabled: boolean;
  transports: string[];
  cloud_relay: boolean;
  peer_count: number;
  peers: {
    peer_id: string;
    display_name: string;
    address: string;
    transport: string;
    encrypted: boolean;
    last_seen_ms: number;
    sync_state: string;
  }[];
}

// --- Optional Sandboxed Feature Modules ------------------------------------

export type ModuleState = "ONLINE" | "IDLE" | "OFF" | "ERROR";

export interface ModuleStatusBase {
  name: string;
  enabled: boolean;
  state: ModuleState;
  device: string;
  vram_used_mb: number;
  vram_budget_mb: number;
  detail: string;
  last_error: string;
  local_only: boolean;
}

export interface LiveCamStatus extends ModuleStatusBase {
  running: boolean;
  consent_required: boolean;
  consent_granted: boolean;
  watermark_local_only: boolean;
  execution_provider: string;
  target_gpu_profile: string;
  gpu_name: string;
  cuda_available: boolean;
  vram_total_mb: number;
  cpu_fallback: boolean;
  enhancer: string;
  source_image: string | null;
  frames_processed: number;
  deps_ready: boolean;
  dependencies: Record<string, boolean>;
}

export interface GodsEyeFeature {
  id: string;
  layer: "satellites" | "flights" | "maritime" | "seismic" | "stations";
  label: string;
  lat: number;
  lon: number;
  alt_km: number;
  severity: string;
  summary: string;
}

export interface GodsEyeFeed {
  source_mode: string;
  timestamp_ms: number;
  layers?: string[];
  features: GodsEyeFeature[];
}

export interface HorizonItem {
  id: string;
  profile: string;
  source: string;
  title: string;
  summary: string;
  score: number;
  url: string;
}

export interface HorizonBrief {
  ok: boolean;
  language: "en" | "zh";
  headline: string;
  markdown: string;
  tts_script: string;
  source_mode: string;
  generated_at_ms: number;
  items: HorizonItem[];
}

export interface HorizonStatus extends ModuleStatusBase {
  default_language: "en" | "zh";
  supported_languages: string[];
  active_profiles: string[];
  allow_live_rss: boolean;
  brief_count: number;
  schedule: {
    enabled: boolean;
    cron: string;
    interval_minutes: number;
    auto_speak_tts: boolean;
    next_run_iso: string | null;
  };
}

// --- Natural Conversational NLU (English / Hindi / Hinglish) ---------------

export interface NluRouteResponse {
  intent: string;
  language: "en" | "hi" | "hinglish";
  confidence: number;
  params: Record<string, unknown>;
  reply: string;
  requires_confirmation: boolean;
  target_tab: string | null;
  canonical_command: string | null;
  executed_result?: Record<string, unknown> | null;
  history_len?: number;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
  language: string;
  intent: string;
  created_at_ms: number;
}

// --- Public API Registry & Defensive RedTeam Lab ---------------------------

export interface ApiRegistryEntry {
  name: string;
  description: string;
  category: string;
  auth: string;
  https: boolean;
  cors: string;
  url: string;
  host: string;
  allowlisted?: boolean;
}

export interface ApiRegistryStatus extends ModuleStatusBase {
  allow_live_calls: boolean;
  allowed_hosts: string[];
  rate_limit_per_minute: number;
  requests_in_window: number;
  cache_ttl_secs: number;
  catalog_count: number;
  categories: string[];
  blocked_auth_bypass: boolean;
}

export interface ApiRegistrySearchResult {
  ok: boolean;
  query: string;
  category: string | null;
  source_mode: string;
  total_catalog: number;
  results: ApiRegistryEntry[];
  error?: string;
}

export interface RedTeamLabProfile {
  id: string;
  name: string;
  description: string;
}

export interface RedTeamLabStatus extends ModuleStatusBase {
  badge: string;
  consent_required: boolean;
  authorized_confirmed: boolean;
  allow_external_targets: boolean;
  allowed_target_scopes: string[];
  profiles: RedTeamLabProfile[];
  run_count: number;
}

export interface RedTeamLabReport {
  ok: boolean;
  blocked?: boolean;
  error?: string;
  badge: string;
  mode?: string;
  profile?: string;
  profile_name?: string;
  scope_kind?: string;
  target?: string;
  files_scanned?: number;
  score?: number;
  findings_count?: number;
  findings?: SecurityFinding[];
  stride_checklist?: { stride: string; control: string }[];
  timestamp_ms?: number;
  external_scanning_performed?: boolean;
}

// --- OpenUltron Pilot & TradingAgents (Research-Only) ----------------------

export interface UltronSkill {
  name: string;
  version: string;
  category: string;
  permission_tier: string;
  description: string;
  inputs: string[];
  no_llm_replay: boolean;
  source: string;
}

export interface UltronMacroStep {
  tool: string;
  args: Record<string, unknown>;
  precondition?: string;
  permission_tier?: string;
}

export interface UltronMacro {
  name: string;
  description: string;
  steps: UltronMacroStep[];
  step_count: number;
  created_at_ms: number;
  last_replayed_ms: number | null;
  replay_count: number;
  no_llm_replay: boolean;
}

export interface UltronStatus extends ModuleStatusBase {
  dry_run_default: boolean;
  require_confirmation_for_actions: boolean;
  never_learn_passwords: boolean;
  no_analytics: boolean;
  no_auto_updater: boolean;
  badge: string;
  skill_count: number;
  macro_count: number;
}

export interface UltronToolChainResult {
  ok: boolean;
  blocked?: boolean;
  dry_run?: boolean;
  model?: string;
  local_only?: boolean;
  content?: string;
  macro_name?: string;
  requires_confirmation?: boolean;
  error?: string;
  tool_results?: {
    step: number;
    tool_name: string;
    status: string;
    permission_tier: string;
    result: Record<string, unknown>;
    latency_ms: number;
  }[];
}

export interface TradingAgentsStatus extends ModuleStatusBase {
  research_only: boolean;
  live_trading_enabled: boolean;
  allow_live_market_data: boolean;
  encrypted_emergency_backup_enabled: boolean;
  backup_cipher: string;
  max_debate_rounds: number;
  supported_tickers: string[];
  analysis_count: number;
  badge: string;
}

export interface TradingResearchReport {
  ok: boolean;
  blocked?: boolean;
  error?: string;
  ticker: string;
  name: string;
  sector: string;
  currency: string;
  horizon: string;
  source_mode: string;
  research_only: boolean;
  live_trading_enabled: boolean;
  disclaimer: string;
  timestamp_ms: number;
  price_series: number[];
  analysts: {
    fundamentals: { role: string; signal: string; headline: string; metrics: Record<string, unknown> };
    sentiment: { role: string; signal: string; headline: string; metrics: Record<string, unknown> };
    news: { role: string; signal: string; headline: string; items: string[] };
    technical: { role: string; signal: string; headline: string; metrics: Record<string, unknown> };
  };
  debate: { round: number; side: "BULL" | "BEAR"; argument: string }[];
  thesis: {
    stance: "BULLISH" | "NEUTRAL" | "BEARISH";
    conviction: number;
    summary: string;
    catalysts: string[];
    invalidation_criteria: string[];
  };
  risk_committee: {
    status: string;
    volatility_tier: string;
    annualized_volatility_pct: number;
    max_drawdown_pct: number;
    liquidity_tier: string;
    max_paper_weight_note: string;
    execution_gate: string;
  };
  genui_block?: string;
}


