# Kaelox API Surface & Contract Reference

All HTTP/JSON + WebSocket routes mirror the canonical Protobuf schema in [kaelox.proto](../proto/kaelox.proto).

## Rust Core Daemon (`http://127.0.0.1:7420`)
| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Daemon & subsystem health check (`python_agents`, `monitor`, `vault`, `sandbox`, `ipc_socket`, `p2p`) |
| `GET` | `/api/telemetry` | Live CPU, RAM, GPU/VRAM, thermal & `ScalingProfile` (tuned for RTX 4070 Ti 12 GB + CPU fallback) |
| `GET` | `/api/monitor` | eBPF / `/proc` read-only top processes, sockets, open FDs, network stats, anomaly alerts |
| `GET` | `/api/events` | Recent structured `KaeloxEvent` ring buffer |
| `GET/POST` | `/api/audit` | Run local-only defensive hardening, recursive secret & lockfile hygiene audit |
| `GET` | `/api/vault/status` | Vault lock state, cipher (`AES-256-GCM`), KDF (`Argon2id`) |
| `POST` | `/api/vault/unlock` | Initialize or unlock vault with master passphrase |
| `POST` | `/api/vault/lock` | Lock vault & zeroize in-memory key/plaintext |
| `POST` | `/api/vault/rekey` | Rotate master passphrase with a fresh Argon2id salt |
| `GET/POST` | `/api/vault/secrets` | List masked entries or encrypt & store a secret |
| `DELETE` | `/api/vault/secrets/{key}` | Remove a secret from the vault |
| `GET` | `/api/sandbox/plugins` | List bundled `.wat`/`.wasm` plugins |
| `POST` | `/api/sandbox/run` | Validate & execute WAT/WASM in fuel-metered Wasmtime sandbox |
| `POST` | `/api/sandbox/promote` | Validate, execute, and promote passing plugin with SHA-256 manifest |
| `GET` | `/api/sandbox/promoted` | List promoted & attested plugins |
| `GET` | `/api/p2p/status` | Local LAN peer ID, mDNS descriptor & sync state (no cloud relay) |
| `POST` | `/api/p2p/peers` | Register an encrypted LAN peer |
| `POST` | `/api/p2p/envelope` | Encrypt payload into an AES-256-GCM LAN sync envelope |
| `POST` | `/api/p2p/receive` | Verify digest & decrypt an incoming AES-256-GCM sync envelope |
| `GET` | `/api/p2p/wireguard` | Return WireGuard LAN peer configuration template |
| `GET/POST` | `/api/notifications` | List or ingest local notification drafts |
| `POST` | `/api/notifications/summarize` | Scan for prompt injection, summarize & draft reply into confirmation queue |
| `POST` | `/api/notifications/{id}/decide` | Explicitly approve or dismiss a drafted reply |
| `WS` | `/ws/telemetry` | Live telemetry push stream |
| `WS` | `/ws/events` | Live zero-copy `EventBus` stream |

## Optional Sandboxed Modules (Proxied via Rust `:7420/api/modules/*` → Python `:7421/modules/*`)
- `GET /api/modules/status` — Aggregate `ONLINE` / `IDLE` / `OFF` / `ERROR` + VRAM state for all 3 modules
- `GET /api/modules/live_cam/status`, `POST /api/modules/live_cam/config`, `POST /api/modules/live_cam/start`, `POST /api/modules/live_cam/stop`, `POST /api/modules/live_cam/process_check`
- `GET /api/modules/gods_eye/status`, `POST /api/modules/gods_eye/config`, `GET /api/modules/gods_eye/feeds?layers=...`
- `GET /api/modules/horizon/status`, `POST /api/modules/horizon/config`, `POST /api/modules/horizon/brief`, `GET /api/modules/horizon/last`

## Python Agent & ML Layer (`http://127.0.0.1:7421`, proxied via `:7420/api/*`)
Full interactive OpenAPI schema is served automatically at `http://127.0.0.1:7421/docs`.
- `GET /agents`, `POST /swarm/execute`, `GET /swarm/workflows`, `GET /predictive/suggestions`
- `GET /memory/search`, `POST /memory/ingest`, `POST /memory/ingest_path`, `GET /memory/graph`, `GET /memory/brief`
- `GET /learning/stats`, `POST /learning/feedback`, `POST /learning/export`, `POST /learning/train_plan`
- `GET /mcp/tools`, `POST /mcp/invoke`, `POST /mcp/rpc` (MCP JSON-RPC 2.0)
- `GET /voice/state`, `POST /voice/command`, `POST /voice/interrupt`

## gRPC Service (`127.0.0.1:50051`)
Generated from `proto/kaelox.proto` (`KaeloxSwarmService`):
- `ExecuteSwarm`, `GetVoiceState`, `GetModulesStatus`, `GetGodsEyeFeed`, `GenerateHorizonBrief`
