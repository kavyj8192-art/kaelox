use crate::types::{WasmValidationRequest, WasmValidationResult};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use sha2::{Digest, Sha256};
use wasmtime::{Config, Engine as WasmEngine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder, Val};

/// Deterministic, fuel-metered, memory-capped WASM Sandbox powered by Wasmtime.
/// Validates and executes plugins/workflows with zero host filesystem or network imports.
pub struct WasmSandbox {
    engine: WasmEngine,
}

struct SandboxState {
    limits: StoreLimits,
}

impl Default for WasmSandbox {
    fn default() -> Self {
        Self::new().expect("failed to initialize Wasmtime sandbox engine")
    }
}

impl WasmSandbox {
    pub fn new() -> anyhow::Result<Self> {
        let mut cfg = Config::new();
        cfg.consume_fuel(true);
        cfg.epoch_interruption(false);
        let engine = WasmEngine::new(&cfg)?;
        Ok(Self { engine })
    }

    pub fn validate_and_run(&self, req: &WasmValidationRequest) -> WasmValidationResult {
        let raw_bytes = if req.is_base64_wasm {
            match B64.decode(req.wat_or_wasm_base64.trim()) {
                Ok(b) => b,
                Err(e) => {
                    return WasmValidationResult {
                        plugin_name: req.plugin_name.clone(),
                        valid: false,
                        executed: false,
                        return_value: None,
                        fuel_consumed: 0,
                        memory_peak_bytes: 0,
                        sha256_hex: String::new(),
                        error: Some(format!("invalid base64 wasm payload: {e}")),
                    };
                }
            }
        } else {
            req.wat_or_wasm_base64.as_bytes().to_vec()
        };

        let mut hasher = Sha256::new();
        hasher.update(&raw_bytes);
        let sha256_hex = hex::encode(hasher.finalize());

        // Compile validates WebAssembly structure, types, and safety deterministically.
        let module = match Module::new(&self.engine, &raw_bytes) {
            Ok(m) => m,
            Err(e) => {
                return WasmValidationResult {
                    plugin_name: req.plugin_name.clone(),
                    valid: false,
                    executed: false,
                    return_value: None,
                    fuel_consumed: 0,
                    memory_peak_bytes: 0,
                    sha256_hex,
                    error: Some(format!("wasm validation failed: {e}")),
                };
            }
        };

        let max_mem = req.max_memory_bytes.clamp(64 * 1024, 64 * 1024 * 1024) as usize;
        let fuel_limit = req.fuel_limit.clamp(1_000, 10_000_000);

        let limits = StoreLimitsBuilder::new()
            .memory_size(max_mem)
            .instances(1)
            .tables(2)
            .build();
        let mut store = Store::new(&self.engine, SandboxState { limits });
        store.limiter(|s| &mut s.limits);
        if let Err(e) = store.set_fuel(fuel_limit) {
            return WasmValidationResult {
                plugin_name: req.plugin_name.clone(),
                valid: true,
                executed: false,
                return_value: None,
                fuel_consumed: 0,
                memory_peak_bytes: 0,
                sha256_hex,
                error: Some(format!("failed to set fuel budget: {e}")),
            };
        }

        // Empty linker guarantees zero host syscalls / zero network / zero filesystem access.
        let linker = Linker::new(&self.engine);
        let instance = match linker.instantiate(&mut store, &module) {
            Ok(i) => i,
            Err(e) => {
                return WasmValidationResult {
                    plugin_name: req.plugin_name.clone(),
                    valid: true,
                    executed: false,
                    return_value: None,
                    fuel_consumed: fuel_limit.saturating_sub(store.get_fuel().unwrap_or(0)),
                    memory_peak_bytes: 0,
                    sha256_hex,
                    error: Some(format!("sandbox rejected imports/instantiation: {e}")),
                };
            }
        };

        let func = match instance.get_func(&mut store, &req.entrypoint) {
            Some(f) => f,
            None => {
                return WasmValidationResult {
                    plugin_name: req.plugin_name.clone(),
                    valid: true,
                    executed: false,
                    return_value: None,
                    fuel_consumed: fuel_limit.saturating_sub(store.get_fuel().unwrap_or(0)),
                    memory_peak_bytes: 0,
                    sha256_hex,
                    error: Some(format!("entrypoint '{}' not exported", req.entrypoint)),
                };
            }
        };

        let params: Vec<Val> = req.args.iter().map(|v| Val::I64(*v)).collect();
        let mut results = vec![Val::I64(0)];
        let call_res = func.call(&mut store, &params, &mut results);
        let fuel_consumed = fuel_limit.saturating_sub(store.get_fuel().unwrap_or(0));
        let memory_peak_bytes = instance
            .get_memory(&mut store, "memory")
            .map(|m| m.data_size(&store) as u64)
            .unwrap_or(0);

        match call_res {
            Ok(()) => WasmValidationResult {
                plugin_name: req.plugin_name.clone(),
                valid: true,
                executed: true,
                return_value: results.first().and_then(|v| v.i64()),
                fuel_consumed,
                memory_peak_bytes,
                sha256_hex,
                error: None,
            },
            Err(e) => WasmValidationResult {
                plugin_name: req.plugin_name.clone(),
                valid: true,
                executed: false,
                return_value: None,
                fuel_consumed,
                memory_peak_bytes,
                sha256_hex,
                error: Some(format!("execution trapped: {e}")),
            },
        }
    }

    /// Validates, executes, and only on success promotes a plugin into the local runtime directory.
    pub fn promote_plugin(
        &self,
        req: &WasmValidationRequest,
        promoted_dir: &std::path::Path,
    ) -> anyhow::Result<WasmValidationResult> {
        let res = self.validate_and_run(req);
        if !res.valid || !res.executed || res.error.is_some() {
            return Ok(res);
        }
        std::fs::create_dir_all(promoted_dir)?;
        let safe_name: String = req
            .plugin_name
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let name = if safe_name.is_empty() { "plugin" } else { &safe_name };
        let ext = if req.is_base64_wasm { "wasm" } else { "wat" };
        let target = promoted_dir.join(format!("{name}.{ext}"));
        std::fs::write(&target, &req.wat_or_wasm_base64)?;
        let manifest = serde_json::json!({
            "name": name,
            "file": target.file_name().and_then(|s| s.to_str()).unwrap_or(""),
            "entrypoint": req.entrypoint,
            "sha256_hex": res.sha256_hex,
            "fuel_consumed": res.fuel_consumed,
            "memory_peak_bytes": res.memory_peak_bytes,
            "verified": true,
        });
        std::fs::write(
            promoted_dir.join(format!("{name}.manifest.json")),
            serde_json::to_vec_pretty(&manifest)?,
        )?;
        Ok(res)
    }
}
