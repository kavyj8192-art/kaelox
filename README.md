# KAELOX — Local-First Personal AI Operating System

**Kaelox** is a production-grade, fully local, privacy-first personal AI operating system and desktop assistant built on a **Rust Core Daemon**, **Python Multi-Agent Swarm**, **Wasmtime Sandbox**, and **Tauri v2 + React/Tailwind obsidian & electric-blue (`#02040a` / `#00D4FF`) Cockpit HUD** — plus a standalone fullscreen **3D Neural Core TV Command Center HUD** (`ui-tauri/public/kaelox-command-center.html`).

- **Zero cloud dependency by default** (`local_only: true`, loopback-bound `127.0.0.1`, AES-256-GCM + Argon2id Zero-Knowledge Vault, `DO_NOT_TRACK=1`).
- **Cloud restriction:** No automatic cloud sync or uploads; optional encrypted emergency backup in `trading_agents` is **OFF by default**.
- **Target desktop profile:** **NVIDIA RTX 4070 Ti (12 GB VRAM) + 32 GB RAM** (with clean CPU fallbacks on any machine without a GPU).

---

## Quick One-Shot Setup (Claude / Coding-Agent Friendly)

> **Giving this repo URL to Claude or another coding agent?** Simply say: *"Clone this repo, run the OS-appropriate installer (`install.ps1` on Windows or `install.sh` on Linux/macOS), verify with `scripts/kaelox_doctor.py`, and report any optional engines to install."*

### Linux / macOS
```bash
git clone https://github.com/kavyj8192-art/kaelox.git
cd kaelox
chmod +x install.sh scripts/kaelox scripts/dev.sh scripts/check_deps.sh
./install.sh
./scripts/kaelox start
```

### Windows 11 (PowerShell)
```powershell
git clone https://github.com/kavyj8192-art/kaelox.git
cd kaelox
powershell -ExecutionPolicy Bypass -File .\install.ps1
```
Start the three services (separate terminals):
```powershell
# 1. Python Swarm & ML Layer (:7421)
cd agents-python; .\.venv\Scripts\uvicorn kaelox_agents.main:app --host 127.0.0.1 --port 7421
# 2. Rust Core Daemon (:7420)
cd core-rust; cargo run --release
# 3. Cockpit HUD (:5173) — or build native .exe/.msi with `npx tauri build`
cd ui-tauri; npm run dev -- --host 127.0.0.1 --port 5173
```

### `kaelox doctor` & CLI Shortcuts
```bash
./scripts/kaelox doctor     # Cross-platform health, privacy & safety-invariant check
./scripts/kaelox test       # Runs check_deps + cargo test + pytest + tsc + vite build
./scripts/kaelox start      # Starts Python (:7421), Rust (:7420), and Cockpit HUD (:5173)
./scripts/kaelox hud        # Prints path/URL to fullscreen 3D Neural Core TV HUD
./scripts/kaelox audit      # Runs local-only defensive security audit via :7420/api/audit
./scripts/kaelox build --bundles deb   # Packages Linux .deb (or omit flags for host OS)
```
On Windows or without bash:
```powershell
python scripts\kaelox_doctor.py
```

### Configuration (`.env.example`)
Kaelox works out of the box with **zero `.env` required**. To override defaults (ports, `KAELOX_DATA_DIR`, `OLLAMA_HOST`, `KAELOX_WHISPER_MODEL`), copy `.env.example` to `.env`. **Never store API keys in `.env`** — store credentials inside the **AES-256-GCM + Argon2id Zero-Knowledge Vault** in the Cockpit HUD.

---

## Optional RTX 4070 Ti (12 GB VRAM) + 32 GB RAM Enhancements

Every optional engine degrades gracefully when absent:

| Optional Engine | Purpose | Install / Enable Command |
| --- | --- | --- |
| **Ollama** | Local neural LLM inference (`14B Q4_K_M` fits 12 GB VRAM) | `ollama pull qwen2.5:14b-instruct-q4_K_M` |
| **Whisper / faster-whisper** | Offline STT (English / Hindi / Hinglish) | `pip install faster-whisper` (browser Web Speech fallback active) |
| **Piper / Coqui TTS** | Low-latency local resonant voice output | Install `piper` binary (browser SpeechSynthesis fallback active) |
| **`cryptography`** | Native `AES-256-GCM` for TradingAgents local encrypted backup | `pip install cryptography` in `agents-python/.venv` (`PBKDF2-CTR-HMAC-SHA256` fallback active) |
| **Linux eBPF (`CAP_BPF`)** | Kernel-level read-only process/file/network monitor | Compile `core-rust/ebpf/kaelox_monitor.bpf.c` with `clang`/`libbpf-dev` (`/proc` fallback active) |
| **Live Cam (`modules/live_cam`)** | Opt-in single-image & camera worker (OFF by default) | `pip install opencv-python onnxruntime-gpu insightface` (explicit consent gate in HUD) |

---

## Architecture & Sandboxed Modules

| Layer | Path | Key Capabilities |
| --- | --- | --- |
| **Rust Core Daemon** | `core-rust/` (`:7420`, `kaelox.sock`) | Tokio async runtime, `EventBus`, **AES-256-GCM + Argon2id Vault**, **RTX 4070 Ti Hardware-Aware Scaler**, **eBPF / `/proc` Monitor**, **Wasmtime Sandbox** (fuel & memory metered), **Defensive Security Auditor**, **LAN P2P Sync** (AES-256-GCM + WireGuard template), confirmation-gated Notifications |
| **Python Swarm & ML** | `agents-python/` (`:7421`, gRPC `:50051`) | 6 specialist agents (`Planner`, `Coder`, `Security Auditor`, `Memory Curator`, `Comm Manager`, `Research Analyst`), HuggingGPT DAG planner, persisted Self-Healing Neural Graph, offline Hybrid RRF Vector Memory & KG, local LoRA JSONL learning hook, Predictive Context, Multimodal Inspector, MCP JSON-RPC 2.0 Bridge, EN/HI/Hinglish NLU, Voice Pipeline |
| **Cockpit HUD & TV HUD** | `ui-tauri/` (`:5173`, Tauri v2) | Obsidian & electric-blue glassmorphism HUD, 60fps Canvas voice orb & waveform, quick-action buttons, **TV HUD** launcher (`public/kaelox-command-center.html` with 3D neural sphere, pulsing blue-white vertical core, 7-color dendrites, synapse particles, `IDLE`/`LISTENING`/`THINKING`/`SPEAKING` modes & mouse parallax) |
| **8 Sandboxed Modules** | `modules/` (`config/modules.json`) | `live_cam` (OFF default, consent-gated) · `gods_eye` (3D spatial globe) · `horizon_radar` (EN/ZH news radar + scheduler) · `api_registry` (`public-apis`, allowlisted & rate-limited) · `redteam_lab` (OFF default, `LAB / AUTHORIZED ONLY` defensive review) · `genui` (OpenUI-Lang streaming renderer + Zod) · **`openultron_pilot`** (`SKILL.md` tools, Teach-a-Task no-LLM replay, no passwords learned, confirm-gated) · **`trading_agents`** (4 analysts, Bull/Bear debate, Risk Committee — **RESEARCH ONLY, live trading locked OFF**) |
| **WASM Plugins** | `wasm-plugins/` | Deterministic WAT plugins (`text_metrics.wat`, `hash_guard.wat`) + `manifest.schema.json` |
| **Contracts & Docs** | `proto/`, `docs/` | `proto/kaelox.proto`, [ARCHITECTURE.md](docs/ARCHITECTURE.md), [OPENAPI.md](docs/OPENAPI.md), [REFERENCE_ADAPTATION.md](docs/REFERENCE_ADAPTATION.md) |

### Reference Adaptations
Built by extracting modular architectural patterns from:
[`open-jarvis/OpenJarvis`](https://github.com/open-jarvis/OpenJarvis) · `DEWARAJ/jarvis-ai-assistant` · `microsoft/JARVIS (HuggingGPT)` · [`hacksider/Deep-Live-Cam`](https://github.com/hacksider/Deep-Live-Cam) · [`bilawalsidhu/gods-eye-view`](https://github.com/bilawalsidhu/gods-eye-view) · [`Thysrael/Horizon`](https://github.com/Thysrael/Horizon) · [`public-apis/public-apis`](https://github.com/public-apis/public-apis) · [`thesysdev/openui`](https://github.com/thesysdev/openui) · [`codeWithNitish01/OpenUltron`](https://github.com/codeWithNitish01/OpenUltron) · [`TauricResearch/TradingAgents`](https://github.com/TauricResearch/TradingAgents).

### Natural Conversational Commands (English / हिंदी / Hinglish)
- `"aaj ki news sunao"` / `"horizon brief"` — Bilingual news briefing + TTS queue
- `"system check karo"` / `"status"` — CPU/RAM/GPU/VRAM & scaling check
- `"gods eye kholo"` — Opens 3D spatial globe
- `"openultron pilot kholo"` — Opens local skills & no-LLM macro runner
- `"analyze NVDA"` / `"share research RELIANCE.NS"` — Isolated TradingAgents research + GenUI sparkline
- `"buy stock NVDA"` — **Hard-blocked** (TradingAgents is strictly research/risk/analysis only)
- `"camera mode on karo"` / `"camera band karo"` — Safe opt-in consent gate / instant stop for `live_cam`
- `"chup ho jao"` / `"stop speaking"` — Instant TTS barge-in interrupt
- `"audit local workspace"` — Local-only defensive security & hardening scan

---

## Testing & Verification Commands

```bash
chmod +x scripts/*.sh scripts/kaelox scripts/kaelox_doctor.py
./scripts/kaelox doctor
./scripts/kaelox test
```
Or individually:
```bash
bash scripts/check_deps.sh
cd core-rust && cargo test --tests
cd agents-python && .venv/bin/pytest -v
cd ui-tauri && npx tsc --noEmit && npm run build
```

## Security & Privacy Guarantees
- `.gitignore` excludes `.kaelox-data/`, `*.sqlite*`, `*.enc.json`, `.env`, private keys, model weights (`*.gguf`, `*.safetensors`, `*.onnx`, `*.bin`, `*.pt`), `target/`, `node_modules/`, `.venv/`, and built installers.
- Loopback binding (`127.0.0.1`) is enforced by default across Rust (`:7420`), Python (`:7421`), gRPC (`:50051`), and Vite (`:5173`).
- `modules/trading_agents` permanently locks `live_trading_enabled: false` and blocks all order/broker actions.
- `modules/openultron_pilot` never learns/stores passwords and gates mutating actions behind confirmation.
