import type {
  ApiRegistrySearchResult,
  ApiRegistryStatus,
  GodsEyeFeed,
  HorizonBrief,
  HorizonStatus,
  LiveCamStatus,
  ModuleStatusBase,
  RedTeamLabStatus,
} from "../types";

export const MOCK_MODULE_STATUSES: ModuleStatusBase[] = [
  {
    name: "live_cam",
    enabled: false,
    state: "OFF",
    device: "cpu",
    vram_used_mb: 0,
    vram_budget_mb: 4096,
    detail: "Disabled by default behind config/modules.json",
    last_error: "",
    local_only: true,
  },
  {
    name: "gods_eye",
    enabled: true,
    state: "ONLINE",
    device: "bridge",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "3D Globe · offline_fallback · 14 contacts",
    last_error: "",
    local_only: true,
  },
  {
    name: "horizon_radar",
    enabled: true,
    state: "IDLE",
    device: "scheduler",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "EN/ZH Radar · on-demand ready",
    last_error: "",
    local_only: true,
  },
  {
    name: "api_registry",
    enabled: true,
    state: "ONLINE",
    device: "cache",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "32 cached APIs · allowlist 9 hosts · OFFLINE CACHE",
    last_error: "",
    local_only: true,
  },
  {
    name: "redteam_lab",
    enabled: false,
    state: "OFF",
    device: "sandbox",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "Disabled by default (LAB / AUTHORIZED ONLY)",
    last_error: "",
    local_only: true,
  },
  {
    name: "genui",
    enabled: true,
    state: "ONLINE",
    device: "renderer",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "OpenUI-Lang · 6 typed components · Zod-validated",
    last_error: "",
    local_only: true,
  },
  {
    name: "openultron_pilot",
    enabled: true,
    state: "ONLINE",
    device: "local-pilot",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "6 SKILL.md tools · 1 no-LLM macro · secret-redacted",
    last_error: "",
    local_only: true,
  },
  {
    name: "trading_agents",
    enabled: true,
    state: "ONLINE",
    device: "cpu/local-llm",
    vram_used_mb: 0,
    vram_budget_mb: 0,
    detail: "4 analysts · Bull/Bear debate · RESEARCH ONLY",
    last_error: "",
    local_only: true,
  },
];

export const MOCK_LIVE_CAM: LiveCamStatus = {
  name: "live_cam",
  enabled: false,
  state: "OFF",
  running: false,
  consent_required: true,
  consent_granted: false,
  local_only: true,
  watermark_local_only: true,
  device: "cpu",
  execution_provider: "CPUExecutionProvider",
  target_gpu_profile: "RTX 4070 Ti (12 GB)",
  gpu_name: "CPU Fallback (nvidia-smi unavailable)",
  cuda_available: false,
  vram_used_mb: 0,
  vram_total_mb: 0,
  vram_budget_mb: 4096,
  cpu_fallback: true,
  enhancer: "none",
  source_image: null,
  frames_processed: 0,
  deps_ready: false,
  dependencies: { cv2: false, onnxruntime: false, insightface: false, gfpgan: false },
  detail: "Disabled by default behind feature flag",
  last_error: "",
};

export function createMockGodsEyeFeed(activeLayers: string[], t = Date.now() / 1000): GodsEyeFeed {
  const s = t * 0.04;
  const all = [
    { id: "sat-iss", layer: "satellites" as const, label: "ISS (ZARYA)", lat: +(51.6 * Math.sin(s * 0.9)).toFixed(2), lon: +((((s * 18) % 360) + 180) % 360 - 180).toFixed(2), alt_km: 421.4, severity: "info", summary: "LEO research station · 7.66 km/s · Incl. 51.6°" },
    { id: "sat-sen", layer: "satellites" as const, label: "SENTINEL-2A", lat: +(64 * Math.cos(s * 0.55)).toFixed(2), lon: +((((s * 12) + 95) % 360) - 180).toFixed(2), alt_km: 786, severity: "info", summary: "ESA Earth observation satellite" },
    { id: "sat-sl", layer: "satellites" as const, label: "STARLINK-4021", lat: +(43.2 * Math.sin(s * 1.1 + 1.4)).toFixed(2), lon: +((((s * 22) - 45) % 360) - 180).toFixed(2), alt_km: 550.2, severity: "info", summary: "Active LEO relay shell" },
    { id: "flt-ai", layer: "flights" as const, label: "AI101 DEL→JFK", lat: 34.2, lon: 42.6, alt_km: 11.3, severity: "info", summary: "FL370 · 895 km/h" },
    { id: "flt-ba", layer: "flights" as const, label: "BA117 LHR→EWR", lat: 50.8, lon: -28.4, alt_km: 10.9, severity: "info", summary: "North Atlantic Track NAT-C · FL360" },
    { id: "flt-nh", layer: "flights" as const, label: "NH106 HND→LAX", lat: 39.1, lon: 168.4, alt_km: 11.6, severity: "info", summary: "Trans-Pacific corridor · FL380" },
    { id: "ves-sg", layer: "maritime" as const, label: "MV AETHER (AIS)", lat: 1.26, lon: 103.85, alt_km: 0, severity: "info", summary: "Malacca Strait · 16.4 kn" },
    { id: "ves-sz", layer: "maritime" as const, label: "MV HORIZON (AIS)", lat: 29.96, lon: 32.55, alt_km: 0, severity: "info", summary: "Suez Corridor · 12.1 kn" },
    { id: "eq-jp", layer: "seismic" as const, label: "M4.8 HONSHU", lat: 36.12, lon: 141.45, alt_km: -32, severity: "watch", summary: "Depth 32 km · Offline cached snapshot" },
    { id: "eq-cl", layer: "seismic" as const, label: "M5.1 ATACAMA", lat: -23.65, lon: -70.92, alt_km: -44, severity: "alert", summary: "Depth 44 km · Subduction zone" },
    { id: "stn-blr", layer: "stations" as const, label: "KAELOX-IN (BLR)", lat: 12.97, lon: 77.59, alt_km: 0.9, severity: "info", summary: "Regional ground telemetry node" },
    { id: "stn-sfo", layer: "stations" as const, label: "GS-WEST (SFO)", lat: 37.77, lon: -122.41, alt_km: 0.05, severity: "info", summary: "Pacific uplink station" },
    { id: "stn-fra", layer: "stations" as const, label: "GS-EU (FRA)", lat: 50.11, lon: 8.68, alt_km: 0.1, severity: "info", summary: "Central Europe relay beacon" },
    { id: "stn-tyo", layer: "stations" as const, label: "GS-APAC (TYO)", lat: 35.67, lon: 139.65, alt_km: 0.04, severity: "info", summary: "East Asia relay node" },
  ];
  return {
    source_mode: "offline_fallback",
    timestamp_ms: Date.now(),
    layers: activeLayers,
    features: all.filter((f) => activeLayers.includes(f.layer)),
  };
}

export const MOCK_HORIZON_STATUS: HorizonStatus = {
  name: "horizon_radar",
  enabled: true,
  state: "IDLE",
  device: "scheduler",
  vram_used_mb: 0,
  vram_budget_mb: 0,
  detail: "EN/ZH Radar · on-demand preview",
  last_error: "",
  local_only: true,
  default_language: "en",
  supported_languages: ["en", "zh"],
  active_profiles: ["ai_systems", "security_eng", "global_tech"],
  allow_live_rss: false,
  brief_count: 0,
  schedule: {
    enabled: false,
    cron: "0 8 * * *",
    interval_minutes: 1440,
    auto_speak_tts: false,
    next_run_iso: null,
  },
};

export function createMockHorizonBrief(lang: "en" | "zh"): HorizonBrief {
  if (lang === "zh") {
    return {
      ok: true,
      language: "zh",
      headline: "Horizon 每日情报简报 · 离线预览 (3 条)",
      markdown: "# Horizon 每日情报简报\n- 4-bit KV 缓存量化降低 14B 显存占用 38%\n- Wasmtime 燃料沙箱隔离 AI 生成工具\n- 只读 eBPF CO-RE 追踪点取代传统轮询监控",
      tts_script: "Horizon 中文简报，共 3 条重点动态。第一条，4-bit KV 缓存量化降低本地 14B 模型显存占用。第二条，Wasmtime 沙箱成为隔离 AI 工具主流方案。",
      source_mode: "offline_fallback",
      generated_at_ms: Date.now(),
      items: [
        { id: "m-zh-1", profile: "ai_systems", source: "本地推理周刊", title: "4-bit KV 缓存量化降低 14B 模型显存占用 38%", summary: "让长上下文多智能体在 RTX 4070 Ti 12 GB 显存内稳定运行。", score: 9.6, url: "https://kaelox.local/radar/kv" },
        { id: "m-zh-2", profile: "security_eng", source: "防御工程简报", title: "Wasmtime 燃料沙箱隔离 AI 生成工作流", summary: "无主机权限验证后才允许进入运行时。", score: 9.2, url: "https://kaelox.local/radar/wasm" },
        { id: "m-zh-3", profile: "global_tech", source: "内核可观测性", title: "只读 eBPF CO-RE 追踪点降低桌面监控开销", summary: "进程与网络状态实时采集且不修改内核行为。", score: 8.5, url: "https://kaelox.local/radar/ebpf" },
      ],
    };
  }
  return {
    ok: true,
    language: "en",
    headline: "Horizon Daily Radar Briefing · Offline Preview (3 Signals)",
    markdown: "# Horizon Daily Radar Briefing\n- 4-bit KV-cache quantization cuts 14B VRAM footprint by 38%\n- Fuel-metered Wasmtime sandboxes isolate LLM-generated tools\n- Read-only eBPF CO-RE tracepoints replace polling monitors",
    tts_script: "Horizon briefing ready with 3 top signals. First, 4-bit KV-cache quantization cuts local 14B VRAM usage by 38 percent. Second, fuel-metered Wasmtime sandboxes isolate generated tools.",
    source_mode: "offline_fallback",
    generated_at_ms: Date.now(),
    items: [
      { id: "m-en-1", profile: "ai_systems", source: "Local Inference Digest", title: "4-bit KV-cache quantization cuts local 14B VRAM footprint by 38%", summary: "Keeps long-context local agents comfortably inside 12 GB GPUs like the RTX 4070 Ti.", score: 9.6, url: "https://kaelox.local/radar/kv" },
      { id: "m-en-2", profile: "security_eng", source: "Defensive Ops Weekly", title: "Fuel-metered Wasmtime sandboxes isolate LLM-generated tools", summary: "Zero-import WASM dry runs validate generated workflows before host runtime entry.", score: 9.2, url: "https://kaelox.local/radar/wasm" },
      { id: "m-en-3", profile: "global_tech", source: "Kernel Observability Notes", title: "Read-only eBPF CO-RE tracepoints replace desktop polling agents", summary: "Sub-millisecond anomaly telemetry with minimal CPU overhead.", score: 8.5, url: "https://kaelox.local/radar/ebpf" },
    ],
  };
}

export const MOCK_API_REGISTRY_STATUS: ApiRegistryStatus = {
  name: "api_registry",
  enabled: true,
  state: "ONLINE",
  device: "cache",
  vram_used_mb: 0,
  vram_budget_mb: 0,
  detail: "Preview catalog · allowlist 9 hosts · OFFLINE CACHE",
  last_error: "",
  local_only: true,
  allow_live_calls: false,
  allowed_hosts: [
    "api.open-meteo.com",
    "api.frankfurter.app",
    "wttr.in",
    "api.dictionaryapi.dev",
    "hacker-news.firebaseio.com",
    "api.github.com",
    "earthquake.usgs.gov",
    "api.wheretheiss.at",
    "en.wikipedia.org",
  ],
  rate_limit_per_minute: 20,
  requests_in_window: 0,
  cache_ttl_secs: 3600,
  catalog_count: 6,
  categories: ["Weather", "Finance", "Security", "News", "Science & Math", "Open Data"],
  blocked_auth_bypass: true,
};

export function mockApiRegistrySearch(query = "", category = ""): ApiRegistrySearchResult {
  const sample = [
    { name: "Open-Meteo", description: "Free weather forecast API requiring no API key", category: "Weather", auth: "No", https: true, cors: "yes", url: "https://api.open-meteo.com/v1/forecast", host: "api.open-meteo.com", allowlisted: true },
    { name: "Frankfurter", description: "Foreign exchange rates and currency conversion (ECB data)", category: "Finance", auth: "No", https: true, cors: "yes", url: "https://api.frankfurter.app/latest", host: "api.frankfurter.app", allowlisted: true },
    { name: "OSV.dev", description: "Open Source Vulnerabilities advisory database lookup", category: "Security", auth: "No", https: true, cors: "yes", url: "https://api.osv.dev/v1/query", host: "api.osv.dev", allowlisted: false },
    { name: "Hacker News", description: "Real-time tech news stories, Ask HN, and comments", category: "News", auth: "No", https: true, cors: "yes", url: "https://hacker-news.firebaseio.com/v0/topstories.json", host: "hacker-news.firebaseio.com", allowlisted: true },
    { name: "USGS Earthquakes", description: "Real-time seismic event GeoJSON feed worldwide", category: "Science & Math", auth: "No", https: true, cors: "yes", url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson", host: "earthquake.usgs.gov", allowlisted: true },
    { name: "Wikipedia REST", description: "Concise summaries and page metadata from Wikipedia", category: "Open Data", auth: "No", https: true, cors: "yes", url: "https://en.wikipedia.org/api/rest_v1/page/summary/Artificial_intelligence", host: "en.wikipedia.org", allowlisted: true },
  ];
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  const results = sample.filter((e) => {
    if (cat && e.category.toLowerCase() !== cat) return false;
    if (!q) return true;
    return `${e.name} ${e.description} ${e.category} ${e.host}`.toLowerCase().includes(q);
  });
  return {
    ok: true,
    query,
    category: category || null,
    source_mode: "offline_preview_catalog",
    total_catalog: sample.length,
    results,
  };
}

export const MOCK_REDTEAM_STATUS: RedTeamLabStatus = {
  name: "redteam_lab",
  enabled: false,
  state: "OFF",
  device: "sandbox",
  vram_used_mb: 0,
  vram_budget_mb: 0,
  detail: "Disabled by default behind config/modules.json (LAB / AUTHORIZED ONLY)",
  last_error: "",
  local_only: true,
  badge: "LAB / AUTHORIZED ONLY",
  consent_required: true,
  authorized_confirmed: false,
  allow_external_targets: false,
  allowed_target_scopes: ["127.0.0.1", "localhost", "::1"],
  profiles: [
    { id: "owasp_stride", name: "OWASP + STRIDE Threat Model", description: "Defensive threat-modeling checklist for local workspaces." },
    { id: "local_api_hardening", name: "Local API & Loopback Hardening", description: "Read-only review of bind addresses, CORS, and debug flags." },
    { id: "secrets_hygiene", name: "Secrets & File Permissions Hygiene", description: "Redacted hardcoded-key and file-mode audit." },
    { id: "desktop_tauri_sandbox", name: "Desktop / Tauri CSP & Sandbox Review", description: "Checks CSP, IPC socket, and sandbox defaults." },
  ],
  run_count: 0,
};
