# Reference Repository Inspection & Pattern Adaptation Matrix

Before scaffolding **Kaelox**, the following three open-source repositories were inspected via their public documentation, architecture specs, and repository metadata. Kaelox **adapts their strongest architectural patterns** into a unified Rust + Python + Tauri v2 + Wasmtime architecture rather than cloning any single codebase.

---

## 1. `open-jarvis/OpenJarvis`
- **Inspected sources:** `https://github.com/open-jarvis/OpenJarvis` and `https://open-jarvis.github.io/OpenJarvis/architecture/overview/` (v1.0.x, Stanford Hazy Research / Scaling Intelligence Lab, Apache-2.0).
- **Core architecture observed:**
  - Five composable primitives: **Intelligence** (model catalog & VRAM metadata), **Engine** (uniform `InferenceEngine` ABC across Ollama, vLLM, SGLang, llama.cpp, OpenAI-compat, cloud), **Agentic Logic** (`BaseAgent` / `ToolUsingAgent`, orchestrator, ReAct, deep research, scheduled/continuous operatives), **Memory** (SQLite/FTS5 zero-dependency default, dense FAISS, BM25, ColBERT, Hybrid RRF fusion + chunking/context injection), and **Learning & Traces** (`TraceStore`, `TraceCollector`, `TraceAnalyzer`, router policies, LoRA/SFT/GRPO hooks).
  - Generic decorator-based **`RegistryBase[T]`** (`EngineRegistry`, `MemoryRegistry`, `AgentRegistry`, `ToolRegistry`, `RouterPolicyRegistry`, `ChannelRegistry`) enabling runtime discovery without modifying factories.
  - Thread-safe pub/sub **`EventBus`** with structured event types (`INFERENCE_START/END`, `TOOL_CALL_START/END`, `MEMORY_STORE/RETRIEVE`, `AGENT_TURN_START/END`, `TELEMETRY_RECORD`, `TRACE_STEP/COMPLETE`, `SECURITY_SCAN/ALERT/BLOCK`, `CHANNEL_MESSAGE_RECEIVED/SENT`).
  - **Voice/Speech layer** (`faster_whisper`, `kokoro_tts`, `voice_io`) and **Sandbox layer** (`sandbox/runner.py`, `wasm_runner`, `mount_security.py`).
  - **Security layer** (`scanner.py` secret/PII scanners, `file_policy.py`, `guardrails.py`, `audit.py`, `injection_scanner.py`).
  - **MCP layer** (`mcp/client`, `mcp/loader`, `mcp/protocol`, `mcp/server`, `mcp/transport`).
  - **Desktop architecture:** FastAPI backend + React/TypeScript frontend + Tauri desktop shell + Rust extension module.

### Patterns Adapted into Kaelox
| OpenJarvis Pattern | Kaelox Implementation | Adaptation / Upgrade |
|---|---|---|
| `RegistryBase[T]` generic decorator registry | `agents-python/kaelox_agents/registry.py` | Async-safe typed registries for engines, agents, tools, memory backends, and MCP handlers. |
| Typed `EventBus` pub/sub spine | `core-rust/src/event_bus.rs` (`tokio::sync::broadcast<Arc<KaeloxEvent>>`) + `agents-python/kaelox_agents/event_bus.py` | Zero-copy `Arc` event dispatch across Rust daemon, WebSocket HUD stream, and Python swarm with correlation IDs. |
| Zero-dep SQLite/FTS5 + Hybrid RRF memory | `agents-python/kaelox_agents/memory.py` | Strictly offline hybrid index (BM25 + dense vector cosine with optional LanceDB/Qdrant backends + SQLite persistence) plus automated Knowledge Graph entity extraction and Markdown documentation synthesis. |
| Unified `InferenceEngine` ABC | `agents-python/kaelox_agents/llm.py` | Supports Ollama, vLLM/OpenAI-compatible local endpoints, and deterministic local fallback engine—steered dynamically by Rust's Hardware-Aware Dynamic Scaler. |
| Trace-driven `Learning` loop | `agents-python/kaelox_agents/learning.py` | Captures traces & explicit user feedback locally in SQLite and exports clean JSONL datasets for offline LoRA fine-tuning (zero cloud egress). |
| Security scanners & guardrails | `agents-python/kaelox_agents/security_scanner.py` + `core-rust/src/security_auditor.rs` | Defensive-only secret/PII/prompt-injection scanning scoped strictly to local workspaces plus Rust host hardening checks. |
| WASM/container sandbox separation | `core-rust/src/sandbox.rs` (Wasmtime) | Deterministic, fuel-metered, memory-bounded WASM execution in Rust **before** any generated plugin or workflow enters the live runtime. |
| Modular voice I/O | `agents-python/kaelox_agents/voice.py` | Provider-pluggable local Whisper STT + Piper/Coqui TTS pipeline with VAD/wake-word state machine, barge-in interruption, and graceful headless fallback. |

---

## 2. `DEWARAJ/jarvis-ai-assistant`
- **Inspected sources:** `https://github.com/DEWARAJ/jarvis-ai-assistant` (README, safety model, model routing, dashboard API).
- **Core architecture observed:**
  - Single orchestrator routing natural-language commands to deterministic handlers, specialist agents, or LLM planning loops.
  - **19 config-driven specialist agents** and multi-agent **council reviews** (research, implementation, testing, security, strategy).
  - **Three explicit permission tiers:**
    1. `Allowed` (reversible, scoped reads, drafting, notes, research).
    2. `Requires confirmation` (shell commands, installs, file moves, outgoing messages, system changes).
    3. `Explicit / high-impact` (deletions, overwrites, shutdowns, critical file edits).
  - **Model profile routing** with automatic fallback chains across configured providers.
  - **Security posture:** prompt-injection framing (external content treated as data, never authority), secrets excluded from logs/memory, no blind retries of side-effecting actions, disabled-by-default LAN remote access.
  - **HUD API surface:** bootstrap, status, alerts, greeting/briefing, TTS, command submission, wake-word + barge-in support.

### Patterns Adapted into Kaelox
| DEWARAJ Pattern | Kaelox Implementation | Adaptation / Upgrade |
|---|---|---|
| Specialist agents + Council reviews | `agents-python/kaelox_agents/swarm.py` | Six core Kaelox specialists (`Planner`, `Coder`, `Security Auditor`, `Memory Curator`, `Comm Manager`, `Research Analyst`) with typed council review passes before returning high-impact plans. |
| Three-tier permission gating + audit log | `agents-python/kaelox_agents/permissions.py` + `core-rust/src/notifications.rs` | Every tool call and outgoing message reply passes through `ALLOWED` / `CONFIRM_REQUIRED` / `EXPLICIT_HIGH_IMPACT` gating; side-effecting actions are never blindly retried by the Self-Healing Neural Graph. |
| Prompt-injection data/authority separation | `agents-python/kaelox_agents/security_scanner.py` + `swarm.py` | Incoming notifications, documents, and tool outputs are wrapped as untrusted data and scanned for override markers before agent consumption. |
| Profile-based fallback routing | `agents-python/kaelox_agents/llm.py` + `core-rust/src/hardware.rs` | Hardware-aware model profiles that automatically downgrade quantization/context window or fall back cleanly when VRAM/thermals tighten. |
| Encrypted secret discipline | `core-rust/src/vault.rs` | Upgrades `.env` discipline to a Zero-Knowledge AES-256-GCM + Argon2id encrypted vault with zeroization on drop and strict log redaction. |

---

## 3. `microsoft/JARVIS` (HuggingGPT)
- **Inspected sources:** HuggingGPT paper (`https://arxiv.org/html/2303.17580v4`) and repository design (`microsoft/JARVIS`).
- **Core architecture observed:**
  - **Four-stage orchestration pipeline:**
    1. *Task Planning:* Decompose user intent into structured sub-tasks with explicit `dep` (dependency) edges and execution order.
    2. *Model/Agent Selection:* Match each sub-task to the best specialist using structured capability descriptions (incremental plugin/agent registration).
    3. *Task Execution:* Resolve `<resource>-<task_id>` placeholders dynamically, run independent tasks concurrently in topological waves, and capture structured outputs.
    4. *Response Generation:* Synthesize all structured task results, confidence levels, and provenance into a unified user-facing answer.

### Patterns Adapted into Kaelox
| HuggingGPT Pattern | Kaelox Implementation | Adaptation / Upgrade |
|---|---|---|
| Four-stage Task Planning → Selection → Execution → Synthesis | `agents-python/kaelox_agents/swarm.py` | `TaskPlanner` builds a typed DAG (`TaskNode` list with `depends_on` and `input_refs`), matches each node to a specialist agent profile, executes ready waves concurrently via `asyncio.gather`, and synthesizes the final response with provenance. |
| `<resource>-<task_id>` dependency resolution | `agents-python/kaelox_agents/neural_graph.py` | Resolves upstream outputs deterministically across nodes, validates acyclic graphs, and feeds execution edges into the Tauri HUD's live **Active Agent Graph**. |
| Hybrid execution + failure resilience | `agents-python/kaelox_agents/neural_graph.py` | Extends HuggingGPT's static DAG with Kaelox's **Self-Healing Neural Graph**: detects node failures, classifies idempotency (never auto-retries side effects), applies fallback strategies/alternate agents, and records mutated improved workflows. |

---

## 4. What Kaelox Builds Beyond All Three References
1. **Rust-first Tokio Core (`core-rust/`):** Orchestration, zero-copy `Arc` EventBus, UDS/IPC framing, hardware telemetry, dynamic scaling, and Wasmtime sandboxing live in a memory-safe, low-overhead Rust daemon.
2. **Zero-Knowledge Local Vault:** AES-256-GCM authenticated encryption with Argon2id KDF and `zeroize` memory scrubbing.
3. **Read-Only eBPF-Ready System Monitor:** Linux kernel observability interface with automatic `/proc` + `sysinfo` cross-platform fallback when unprivileged or on macOS/Windows.
4. **Encrypted LAN P2P Node Sync:** Local-only device discovery and encrypted peer envelope sync design (zero cloud dependency).
5. **Hardware-Aware Dynamic Scaling:** Live CPU/RAM/GPU/VRAM/thermal feedback automatically computes recommended LLM context windows, quantization levels, and GPU layer offloading.
6. **Futuristic Cockpit HUD (Tauri v2):** Unified real-time dark cockpit combining telemetry gauges, active multi-agent DAG graph, voice waveform, vector memory/KG browser, vault, defensive auditor, WASM sandbox, MCP registry, and structured log stream.
