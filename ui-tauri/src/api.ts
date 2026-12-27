import type {
  ApiRegistrySearchResult,
  ApiRegistryStatus,
  AuditReport,
  ConversationTurn,
  GodsEyeFeed,
  HealthStatus,
  HorizonBrief,
  HorizonStatus,
  KaeloxEvent,
  KnowledgeGraphData,
  LiveCamStatus,
  McpTool,
  MemoryResult,
  ModuleStatusBase,
  NluRouteResponse,
  NotificationItem,
  P2pStatus,
  RedTeamLabReport,
  RedTeamLabStatus,
  SwarmResponse,
  SystemMonitorReport,
  TelemetrySnapshot,
  TradingAgentsStatus,
  TradingResearchReport,
  UltronMacro,
  UltronMacroStep,
  UltronSkill,
  UltronStatus,
  UltronToolChainResult,
  VaultEntry,
  VaultStatus,
  VoiceState,
  WasmPlugin,
  WasmResult,
} from "./types";

const BASE = "";

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const kaeloxApi = {
  health: () => reqJson<HealthStatus>("/health"),
  telemetry: () => reqJson<TelemetrySnapshot>("/api/telemetry"),
  monitor: () => reqJson<SystemMonitorReport>("/api/monitor"),
  events: (limit = 40) => reqJson<{ events: KaeloxEvent[] }>(`/api/events?limit=${limit}`),
  runAudit: () => reqJson<AuditReport>("/api/audit", { method: "POST" }),

  vaultStatus: () => reqJson<VaultStatus>("/api/vault/status"),
  vaultUnlock: (passphrase: string) =>
    reqJson<VaultStatus>("/api/vault/unlock", { method: "POST", body: JSON.stringify({ passphrase }) }),
  vaultLock: () => reqJson<VaultStatus>("/api/vault/lock", { method: "POST" }),
  vaultList: () => reqJson<{ entries: VaultEntry[] }>("/api/vault/secrets"),
  vaultSave: (key: string, value: string, category: string) =>
    reqJson<VaultEntry>("/api/vault/secrets", {
      method: "POST",
      body: JSON.stringify({ key, value, category }),
    }),
  vaultDelete: (key: string) =>
    reqJson<{ deleted: boolean }>(`/api/vault/secrets/${encodeURIComponent(key)}`, { method: "DELETE" }),
  vaultRekey: (new_passphrase: string) =>
    reqJson<VaultStatus>("/api/vault/rekey", { method: "POST", body: JSON.stringify({ new_passphrase }) }),

  executeSwarm: (
    prompt: string,
    opts?: {
      simulate_failure_role?: string;
      enable_council_review?: boolean;
      attachments?: string[];
      language?: string;
      session_id?: string;
    },
  ) =>
    reqJson<SwarmResponse>("/api/swarm/execute", {
      method: "POST",
      body: JSON.stringify({ prompt, allow_auto_heal: true, enable_council_review: true, ...opts }),
    }),
  swarmWorkflows: () => reqJson<{ healed_patterns: Record<string, string> }>("/api/swarm/workflows"),

  nluRoute: (text: string, session_id = "default", auto_execute_safe = true) =>
    reqJson<NluRouteResponse>("/api/nlu/route", {
      method: "POST",
      body: JSON.stringify({ text, session_id, auto_execute_safe }),
    }),
  conversationHistory: (session_id = "default", limit = 20) =>
    reqJson<{ session_id: string; turns: ConversationTurn[] }>(
      `/api/conversation/history?session_id=${encodeURIComponent(session_id)}&limit=${limit}`,
    ),
  conversationClear: (session_id = "default") =>
    reqJson<{ ok: boolean; session_id: string }>("/api/conversation/clear", {
      method: "POST",
      body: JSON.stringify({ session_id }),
    }),

  memorySearch: (q: string) =>
    reqJson<{ results: MemoryResult[] }>(`/api/memory/search?q=${encodeURIComponent(q)}&limit=6`),
  memoryIngest: (source: string, doc_type: string, content: string) =>
    reqJson<{ id: string }>("/api/memory/ingest", {
      method: "POST",
      body: JSON.stringify({ source, doc_type, content }),
    }),
  memoryIngestPath: (path: string) =>
    reqJson<{ ok: boolean; indexed: number; error?: string }>("/api/memory/ingest_path", {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  memoryGraph: () => reqJson<KnowledgeGraphData>("/api/memory/graph"),
  memoryBrief: (topic: string) =>
    reqJson<{ topic: string; markdown: string }>(`/api/memory/brief?topic=${encodeURIComponent(topic)}`),

  learningStats: () =>
    reqJson<{
      enabled?: boolean;
      trace_count: number;
      feedback_count: number;
      avg_rating: number | null;
      healed_workflow_events: number;
      lora_ready_samples: number;
    }>("/api/learning/stats"),
  learningToggle: (enabled: boolean) =>
    reqJson<{ enabled: boolean; trace_count: number; feedback_count: number; lora_ready_samples: number }>(
      "/api/learning/toggle",
      { method: "POST", body: JSON.stringify({ enabled }) },
    ),
  predictiveSuggestions: () =>
    reqJson<{ topic_counts: Record<string, number>; suggestions: string[] }>("/api/predictive/suggestions"),
  learningFeedback: (correlation_id: string, prompt: string, original_response: string, rating: number, correction?: string) =>
    reqJson<{ stored_locally: boolean }>("/api/learning/feedback", {
      method: "POST",
      body: JSON.stringify({ correlation_id, prompt, original_response, rating, correction }),
    }),
  learningExport: () =>
    reqJson<{ exported_samples: number; path: string }>("/api/learning/export", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  learningTrainPlan: () =>
    reqJson<{
      ready_to_execute: boolean;
      sample_count: number;
      generated_script: string;
      hyperparameters: Record<string, unknown>;
      install_hint: string | null;
    }>("/api/learning/train_plan", { method: "POST", body: JSON.stringify({}) }),

  wasmPlugins: () => reqJson<{ plugins: WasmPlugin[] }>("/api/sandbox/plugins"),
  wasmPromoted: () => reqJson<{ promoted: { name: string; sha256_hex: string; fuel_consumed: number }[] }>("/api/sandbox/promoted"),
  wasmRun: (payload: {
    plugin_name: string;
    wat_or_wasm_base64: string;
    entrypoint: string;
    args: number[];
    fuel_limit: number;
  }) => reqJson<WasmResult>("/api/sandbox/run", { method: "POST", body: JSON.stringify(payload) }),
  wasmPromote: (payload: {
    plugin_name: string;
    wat_or_wasm_base64: string;
    entrypoint: string;
    args: number[];
    fuel_limit: number;
  }) => reqJson<{ promoted: boolean; result: WasmResult }>("/api/sandbox/promote", { method: "POST", body: JSON.stringify(payload) }),

  mcpTools: () => reqJson<{ tools: McpTool[] }>("/api/mcp/tools"),
  mcpInvoke: (tool_name: string, args: Record<string, unknown>, confirmed: boolean) =>
    reqJson<{ ok: boolean; blocked?: boolean; result?: unknown; error?: string }>("/api/mcp/invoke", {
      method: "POST",
      body: JSON.stringify({ tool_name, arguments: args, confirmed }),
    }),
  mcpRpc: (method: string, params: Record<string, unknown> = {}) =>
    reqJson<Record<string, unknown>>("/api/mcp/rpc", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
    }),

  notifications: () => reqJson<{ notifications: NotificationItem[] }>("/api/notifications"),
  notificationsReaderStatus: () =>
    reqJson<{ platform: string; backend: string; fallback_active: boolean; requires_confirmation_to_send: boolean }>(
      "/api/notifications/reader_status",
    ),
  summarizeNotification: (source_app: string, sender: string, body: string) =>
    reqJson<{ notification: NotificationItem; scan?: string[] }>("/api/notifications/summarize", {
      method: "POST",
      body: JSON.stringify({ source_app, sender, body }),
    }),
  decideNotification: (id: string, approve: boolean) =>
    reqJson<NotificationItem>(`/api/notifications/${encodeURIComponent(id)}/decide`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    }),

  p2pStatus: () => reqJson<P2pStatus>("/api/p2p/status"),
  p2pToggle: (enabled: boolean) =>
    reqJson<P2pStatus>("/api/p2p/toggle", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  registerPeer: (display_name: string, address: string, transport: string) =>
    reqJson("/api/p2p/peers", {
      method: "POST",
      body: JSON.stringify({ display_name, address, transport }),
    }),
  p2pEncrypt: (payload: Record<string, unknown>) =>
    reqJson<{ sender_peer_id: string; digest_hex: string; nonce_b64: string; ciphertext_b64: string; timestamp_ms: number }>("/api/p2p/envelope", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  p2pReceive: (envelope: Record<string, unknown>) =>
    reqJson<{ verified: boolean; payload?: unknown; error?: string }>("/api/p2p/receive", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  p2pWireguard: () => reqJson<{ local_peer_id: string; config: string }>("/api/p2p/wireguard"),

  voiceState: () => reqJson<VoiceState>("/api/voice/state"),
  voiceCommand: (text: string) =>
    reqJson<{ transcript: string; reply: string; tts_backend: string }>("/api/voice/command", {
      method: "POST",
      body: JSON.stringify({ text, speak_reply: true }),
    }),
  voiceInterrupt: () => reqJson<VoiceState>("/api/voice/interrupt", { method: "POST" }),

  modulesStatus: () => reqJson<{ modules: ModuleStatusBase[]; local_only_default: boolean }>("/api/modules/status"),
  liveCamStatus: () => reqJson<LiveCamStatus>("/api/modules/live_cam/status"),
  liveCamConfig: (payload: { enabled?: boolean; consent_granted?: boolean; preferred_device?: string; enhancer?: string }) =>
    reqJson<LiveCamStatus>("/api/modules/live_cam/config", { method: "POST", body: JSON.stringify(payload) }),
  liveCamStart: (payload: { source_image?: string; consent_granted?: boolean } = {}) =>
    reqJson<{ ok: boolean; error?: string; status: LiveCamStatus }>("/api/modules/live_cam/start", { method: "POST", body: JSON.stringify(payload) }),
  liveCamStop: () =>
    reqJson<{ ok: boolean; status: LiveCamStatus }>("/api/modules/live_cam/stop", { method: "POST" }),
  liveCamProcessCheck: (source_path: string, target_path: string) =>
    reqJson<Record<string, unknown>>("/api/modules/live_cam/process_check", {
      method: "POST",
      body: JSON.stringify({ source_path, target_path }),
    }),

  godsEyeFeeds: (layers?: string[]) =>
    reqJson<GodsEyeFeed>(`/api/modules/gods_eye/feeds${layers?.length ? `?layers=${encodeURIComponent(layers.join(","))}` : ""}`),
  godsEyeConfig: (payload: { enabled?: boolean; allow_live_public_feeds?: boolean; sensor_mode?: string }) =>
    reqJson<ModuleStatusBase>("/api/modules/gods_eye/config", { method: "POST", body: JSON.stringify(payload) }),

  horizonStatus: () => reqJson<HorizonStatus>("/api/modules/horizon/status"),
  horizonConfig: (payload: Record<string, unknown>) =>
    reqJson<HorizonStatus>("/api/modules/horizon/config", { method: "POST", body: JSON.stringify(payload) }),
  horizonBrief: (language: "en" | "zh" = "en", max_items = 6) =>
    reqJson<HorizonBrief>("/api/modules/horizon/brief", {
      method: "POST",
      body: JSON.stringify({ language, max_items }),
    }),
  horizonLast: () => reqJson<{ brief: HorizonBrief | null; history: unknown[] }>("/api/modules/horizon/last"),

  apiRegistryStatus: () => reqJson<ApiRegistryStatus>("/api/modules/api_registry/status"),
  apiRegistryConfig: (payload: {
    enabled?: boolean;
    allow_live_calls?: boolean;
    rate_limit_per_minute?: number;
    allowed_hosts?: string[];
  }) =>
    reqJson<ApiRegistryStatus>("/api/modules/api_registry/config", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  apiRegistrySearch: (q = "", category = "", httpsOnly = false, limit = 20) =>
    reqJson<ApiRegistrySearchResult>(
      `/api/modules/api_registry/search?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&https_only=${httpsOnly}&limit=${limit}`,
    ),
  apiRegistryFetch: (url: string) =>
    reqJson<{ ok: boolean; blocked: boolean; source_mode: string; host?: string; status_code?: number; preview?: string; reason?: string }>(
      "/api/modules/api_registry/fetch",
      { method: "POST", body: JSON.stringify({ url }) },
    ),

  redTeamStatus: () => reqJson<RedTeamLabStatus>("/api/modules/redteam_lab/status"),
  redTeamConfig: (payload: { enabled?: boolean; authorized_confirmed?: boolean }) =>
    reqJson<{ ok: boolean; blocked?: boolean; error?: string; status: RedTeamLabStatus }>(
      "/api/modules/redteam_lab/config",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  redTeamAssess: (payload: { target: string; profile: string; authorized_confirmed: boolean }) =>
    reqJson<RedTeamLabReport>("/api/modules/redteam_lab/assess", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  redTeamRevoke: () =>
    reqJson<{ ok: boolean; status: RedTeamLabStatus }>("/api/modules/redteam_lab/revoke", { method: "POST" }),

  genUiStatus: () => reqJson<ModuleStatusBase>("/api/modules/genui/status"),
  genUiSpec: (compact = false) =>
    reqJson<{ library: Record<string, unknown>; system_prompt: string }>(`/api/modules/genui/spec?compact=${compact}`),
  genUiValidate: (source: string) =>
    reqJson<{ valid: boolean; partial_valid: boolean; node_count: number; errors: string[]; fallback_text: string | null }>(
      "/api/modules/genui/validate",
      { method: "POST", body: JSON.stringify({ source }) },
    ),
  genUiRender: (kind: string, data?: Record<string, unknown>) =>
    reqJson<{ ok: boolean; kind: string; block: string; validation: Record<string, unknown> }>(
      "/api/modules/genui/render",
      { method: "POST", body: JSON.stringify({ kind, data }) },
    ),

  ultronStatus: () => reqJson<UltronStatus>("/api/modules/openultron/status"),
  ultronConfig: (payload: { enabled?: boolean; dry_run_default?: boolean; require_confirmation_for_actions?: boolean }) =>
    reqJson<UltronStatus>("/api/modules/openultron/config", { method: "POST", body: JSON.stringify(payload) }),
  ultronSkills: () => reqJson<{ skills: UltronSkill[]; local_only: boolean }>("/api/modules/openultron/skills"),
  ultronMacros: () => reqJson<{ macros: UltronMacro[] }>("/api/modules/openultron/macros"),
  ultronRecordMacro: (payload: { name: string; description?: string; steps: UltronMacroStep[] }) =>
    reqJson<{ ok: boolean; blocked?: boolean; name?: string; redactions_applied?: number; error?: string }>(
      "/api/modules/openultron/macros",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  ultronDeleteMacro: (name: string) =>
    reqJson<{ ok: boolean; deleted: string }>("/api/modules/openultron/macros/delete", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  ultronReplay: (name: string, dry_run = true, confirmed = false) =>
    reqJson<UltronToolChainResult>("/api/modules/openultron/replay", {
      method: "POST",
      body: JSON.stringify({ name, dry_run, confirmed }),
    }),
  ultronToolChain: (steps: UltronMacroStep[], dry_run = true, confirmed = false) =>
    reqJson<UltronToolChainResult>("/api/modules/openultron/tool_chain", {
      method: "POST",
      body: JSON.stringify({ steps, dry_run, confirmed }),
    }),

  tradingStatus: () => reqJson<TradingAgentsStatus>("/api/modules/trading_agents/status"),
  tradingConfig: (payload: {
    enabled?: boolean;
    allow_live_market_data?: boolean;
    encrypted_emergency_backup_enabled?: boolean;
    max_debate_rounds?: number;
  }) =>
    reqJson<{ ok: boolean; blocked?: boolean; error?: string; status: TradingAgentsStatus }>(
      "/api/modules/trading_agents/config",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  tradingAnalyze: (ticker: string, horizon = "swing", debate_rounds = 2) =>
    reqJson<TradingResearchReport>("/api/modules/trading_agents/analyze", {
      method: "POST",
      body: JSON.stringify({ ticker, horizon, debate_rounds, action: "research" }),
    }),
  tradingHistory: () =>
    reqJson<{ history: TradingResearchReport[]; research_only: boolean; live_trading_enabled: boolean }>(
      "/api/modules/trading_agents/history",
    ),
  tradingOrderBlockCheck: (action = "place_order") =>
    reqJson<{ ok: boolean; blocked: boolean; error?: string }>("/api/modules/trading_agents/order_block_check", {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  tradingBackup: (passphrase: string) =>
    reqJson<{ ok: boolean; blocked?: boolean; path?: string; cipher?: string; entries_exported?: number; error?: string }>(
      "/api/modules/trading_agents/backup",
      { method: "POST", body: JSON.stringify({ passphrase }) },
    ),
};

export function connectWs<T>(path: string, onMessage: (data: T) => void): () => void {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const url = `${proto}://${window.location.host}${path}`;
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | undefined;

  const open = () => {
    if (closed) return;
    try {
      ws = new WebSocket(url);
      ws.onmessage = (ev) => {
        try {
          onMessage(JSON.parse(ev.data) as T);
        } catch {
          // ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (!closed) {
          timer = window.setTimeout(open, 2500);
        }
      };
    } catch {
      if (!closed) {
        timer = window.setTimeout(open, 3000);
      }
    }
  };
  open();

  return () => {
    closed = true;
    if (timer) window.clearTimeout(timer);
    ws?.close();
  };
}
