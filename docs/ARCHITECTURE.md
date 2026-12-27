# Kaelox Architecture

Kaelox is a fully local, privacy-first personal AI operating system structured around a **zero-copy Rust core daemon**, a **Python multi-agent ML runtime**, a **deterministic Wasmtime plugin sandbox**, **optional feature-flagged modules**, and a **Tauri v2 electric-blue & obsidian cockpit HUD**.

## System Topology

```mermaid
flowchart LR
  UI["ui-tauri\n(Tauri v2 + React/TS + Tailwind\n#070B14 / #00D4FF HUD)"] <-->|"HTTP/REST + WebSocket\n(:7420)"| Core["core-rust\n(Tokio Daemon + EventBus)"]
  Core <-->|"Typed JSON / UDS IPC (kaelox.sock)\n+ gRPC (:50051)"| Py["agents-python\n(FastAPI Swarm + Memory + Voice)"]
  Core --> Vault["AES-256-GCM + Argon2id\nZero-Knowledge Vault"]
  Core --> Scaler["Hardware-Aware Scaler\n(RTX 4070 Ti + CPU Fallback)"]
  Core --> Monitor["eBPF CO-RE Monitor\n(/proc & sysinfo fallback)"]
  Core --> Wasm["Wasmtime Sandbox\n(Fuel & Memory Metered)"]
  Core --> P2P["LAN P2P Sync\n(AES-256-GCM / WireGuard)"]
  Core --> Audit["Defensive Security\nAuditor (Local Only)"]
  Py --> Swarm["6-Agent Swarm\n(HuggingGPT DAG + Council)"]
  Py --> Graph["Self-Healing Neural Graph\n(SQLite Persisted)"]
  Py --> Mem["Offline Vector Memory\n+ KG & Doc Synthesizer"]
  Py --> Learn["Local Trace & Offline\nLoRA Script Builder"]
  Py --> MCP["MCP JSON-RPC 2.0\n& Coding Agent Bridge"]
  Py --> Voice["Whisper STT + Piper/Coqui TTS\n(Wake-word + Barge-in)"]
  Py --> Mods["Optional Sandboxed Modules\n(config/modules.json)"]
  Mods --> LC["live_cam (opt-in OFF)"]
  Mods --> GE["gods_eye (3D Globe)"]
  Mods --> HR["horizon_radar (EN/ZH)"]
```

## Build & Data Flow Guarantees
1. **Strict Local-First Privacy:** Zero cloud telemetry or external API calls by default. Vault keys never leave Rust memory unencrypted and are scrubbed with `zeroize`.
2. **Deterministic Sandboxing:** Any generated workflow or plugin is validated and executed inside `core-rust/src/sandbox.rs` (Wasmtime with strict fuel metering and memory caps) before promotion.
3. **Safety-Gated Side Effects:** Adapted from `DEWARAJ/jarvis-ai-assistant`, all actions classify into `ALLOWED`, `CONFIRM_REQUIRED`, or `EXPLICIT_HIGH_IMPACT`. Outgoing messages/replies and destructive operations require explicit user approval and are never blindly retried.
4. **Feature-Flagged Optional Modules:** `config/modules.json` keeps `live_cam` disabled by default behind an explicit consent gate, while `gods_eye` and `horizon_radar` route strictly through the Rust ↔ Python bridge with offline fallback data.
5. **Graceful Cross-Platform Fallbacks:** Every optional subsystem (GPU/NVML, Linux eBPF, microphone/Whisper, Piper/Coqui TTS, Ollama/vLLM, live RSS/spatial feeds, native Tauri GTK/WebKit shell) degrades cleanly without crashing.

## Port Allocation
| Service | Address | Protocol |
|---|---|---|
| Rust Core Daemon (`kaelox-core`) | `127.0.0.1:7420` | HTTP/REST + WebSocket (`/ws/events`, `/ws/telemetry`) |
| Rust ↔ Python IPC Socket | `.kaelox-data/kaelox.sock` | Length-prefixed Unix Domain Socket (`0600`) |
| Python Agent Layer (`kaelox-agents`) | `127.0.0.1:7421` | FastAPI HTTP/REST + OpenAPI (`/docs`) |
| Python gRPC Service (`KaeloxSwarmService`) | `127.0.0.1:50051` | gRPC / Protobuf (`proto/kaelox.proto`) |
| Vite / Cockpit HUD Dev Server | `127.0.0.1:5173` | HTTP (proxies `/api`, `/health`, `/ws` to `:7420`) |
| Local Ollama (optional) | `127.0.0.1:11434` | HTTP |
| Local vLLM (optional) | `127.0.0.1:8000` | OpenAI-compatible HTTP |

## Directory Layout
- `config/modules.json` — Feature flags, consent state, and Horizon schedule config.
- `proto/kaelox.proto` — Canonical Protobuf/gRPC schema mirrored 1:1 by Rust, Python, and TypeScript.
- `core-rust/` — Tokio async daemon, EventBus, Vault, Hardware Scaler, eBPF Monitor + `ebpf/kaelox_monitor.bpf.c`, Defensive Auditor, Wasmtime Sandbox, P2P Sync, UDS IPC, Notification Gate, module proxy bridge.
- `agents-python/` — Registry pattern, 6-agent swarm, HuggingGPT DAG planner, persisted Self-Healing Neural Graph, offline Vector Memory & Knowledge Graph, LoRA trace learning & script generator, persisted Predictive Context, multimodal inspector, MCP JSON-RPC 2.0 bridge, Voice pipeline, gRPC server, `modules_bridge.py`.
- `modules/` — Optional sandboxed feature modules: `live_cam/`, `gods_eye/`, `horizon_radar/`, `api_registry/`, `redteam_lab/`, `genui/`, `openultron_pilot/`, `trading_agents/`.
- `wasm-plugins/` — Sample deterministic WAT plugins (`text_metrics.wat`, `hash_guard.wat`) and `manifest.schema.json`.
- `ui-tauri/` — Tauri v2 native desktop shell + React/TypeScript/Tailwind CSS electric-blue & obsidian cockpit HUD.
- `docs/` — Architecture, reference adaptation matrix, and API overview.
- `scripts/` — Non-blocking dependency check (`check_deps.sh`) and unified dev launcher (`dev.sh`).

## Adapted Reference Patterns

| Reference Repository | Patterns Adapted | Kaelox Modules |
| --- | --- | --- |
| [`open-jarvis/OpenJarvis`](https://github.com/open-jarvis/OpenJarvis) | Unified `InferenceEngine` ABC & registry (`RegistryBase[T]`), plugin/tool orchestration, offline vector memory & context synthesis, wake-word/interruptible STT+TTS pipeline | `agents-python/kaelox_agents/{llm,registry,memory,voice,mcp_bridge}.py` |
| `DEWARAJ/jarvis-ai-assistant` | 6-specialist multi-agent swarm, council review verdicts, 3-tier permission gates (`ALLOWED` / `CONFIRM_REQUIRED` / `EXPLICIT_HIGH_IMPACT`), strict side-effect guards | `agents-python/kaelox_agents/{swarm,permissions,notifications}.py`, `core-rust/src/notifications.rs` |
| `microsoft/JARVIS (HuggingGPT)` | 4-stage Task Planning → Model/Specialist Selection → DAG Execution → Synthesis with persisted self-healing retry/fallback recovery | `agents-python/kaelox_agents/{swarm,neural_graph,predictive}.py` |
| `thesysdev/openui` | Compact OpenUI-Lang streaming block dialect (`:::kaelox-ui`), auto-generated LLM prompt specs from component registry, strict Zod prop validation & plain-text fallback | `modules/genui/`, `ui-tauri/src/genui/` |
| `hacksider/Deep-Live-Cam` | Opt-in, disabled-by-default single-image & camera worker with consent gate, CUDA/RTX 4070 Ti + CPU fallback | `modules/live_cam/`, `ui-tauri/src/components/LiveCamPanel.tsx` |
| `bilawalsidhu/gods-eye-view` | 3D orbital/spatial intelligence globe routed strictly via Rust ↔ Python bridge with offline fallback | `modules/gods_eye/`, `ui-tauri/src/components/GodsEyePanel.tsx` |
| `Thysrael/Horizon` | Profile-driven bilingual (`en`/`zh`) news radar, rubric scoring, scheduled brief runner & TTS queue | `modules/horizon_radar/`, `ui-tauri/src/components/HorizonRadarPanel.tsx` |
| `public-apis/public-apis` | Cached searchable free API catalog guarded by HTTPS/allowlist/private-IP & sliding-window rate limits | `modules/api_registry/`, `ui-tauri/src/components/ApiRegistryPanel.tsx` |
| [`codeWithNitish01/OpenUltron`](https://github.com/codeWithNitish01/OpenUltron) | `agentskills.io` `SKILL.md` YAML tool catalog, Teach-a-Task deterministic no-LLM macro replay (secret-redacted, never learns passwords, precondition checks), structured `tool_results` envelope, `DO_NOT_TRACK` / no-analytics env flags | `modules/openultron_pilot/`, `agents-python/kaelox_agents/mcp_bridge.py`, `ui-tauri/src/components/OpenUltronPanel.tsx` |
| [`TauricResearch/TradingAgents`](https://github.com/TauricResearch/TradingAgents) | Isolated 4-analyst research team (`fundamentals`, `sentiment`, `news`, `technical` via local NumPy), adversarial `Bull` vs `Bear` debate, read-only thesis & risk committee — **permanently locked to research only (ZERO live trade execution)**, opt-in local encrypted emergency backup | `modules/trading_agents/`, `ui-tauri/src/components/TradingAgentsPanel.tsx` |

