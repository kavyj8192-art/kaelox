# Kaelox WASM Plugins

Every generated workflow or third-party plugin **must** pass deterministic validation and execution inside `core-rust/src/sandbox.rs` (powered by **Wasmtime**) before entering the live runtime.

## Security Boundaries
- **No WASI filesystem/network grants by default** (pure deterministic computation sandbox).
- **Fuel metering** prevents infinite loops or runaway CPU usage.
- **Memory caps** restrict linear memory allocation (default: 4 MiB).
- **SHA-256 attestation** computed on every loaded module before execution.

## Included Plugins
- `plugins/text_metrics.wat` — Computes deterministic weighted quality score `(len * 2 + words * 5)`.
- `plugins/hash_guard.wat` — Deterministic rolling hash fold `(seed * 31 + value) mod 0x7fffffff` for payload integrity checks.
- `manifest.schema.json` — JSON Schema defining plugin metadata, entrypoint, fuel budget, and permission tier.
