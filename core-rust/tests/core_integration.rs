use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use kaelox_core::api::{build_router, AppState};
use kaelox_core::config::CoreConfig;
use kaelox_core::event_bus::EventBus;
use kaelox_core::hardware::compute_scaling_profile;
use kaelox_core::ipc::{decode_frame, encode_frame, IpcEnvelope};
use kaelox_core::notifications::NotificationBridge;
use kaelox_core::sandbox::WasmSandbox;
use kaelox_core::security_auditor::run_local_audit;
use kaelox_core::types::{EventSeverity, WasmValidationRequest};
use kaelox_core::vault::ZeroKnowledgeVault;
use serde_json::json;
use tempfile::tempdir;
use tower::ServiceExt;

#[test]
fn vault_encrypts_persists_and_locks() {
    let dir = tempdir().unwrap();
    let vault_path = dir.path().join("vault.enc.json");
    let vault = ZeroKnowledgeVault::new(&vault_path);

    assert!(!vault.status().initialized);
    assert!(!vault.status().unlocked);

    vault.unlock("kaelox-strong-passphrase").unwrap();
    assert!(vault.status().unlocked);

    let entry = vault
        .set_secret("OPENAI_LOCAL_KEY", "sk-local-test-9876", "llm")
        .unwrap();
    assert_eq!(entry.masked_preview, "••••••••9876");
    assert_eq!(vault.get_secret("OPENAI_LOCAL_KEY").unwrap().as_str(), "sk-local-test-9876");

    // Verify ciphertext on disk never leaks plaintext.
    let disk_raw = std::fs::read_to_string(&vault_path).unwrap();
    assert!(!disk_raw.contains("sk-local-test-9876"));
    assert!(disk_raw.contains("AES-256-GCM"));
    assert!(disk_raw.contains("Argon2id"));

    vault.lock();
    assert!(!vault.status().unlocked);
    assert!(vault.get_secret("OPENAI_LOCAL_KEY").is_err());

    // Wrong passphrase must fail authentication.
    assert!(vault.unlock("wrong-passphrase").is_err());

    // Correct passphrase restores secret.
    vault.unlock("kaelox-strong-passphrase").unwrap();
    assert_eq!(vault.get_secret("OPENAI_LOCAL_KEY").unwrap().as_str(), "sk-local-test-9876");
}

#[test]
fn hardware_scaler_envelopes() {
    let thermal = compute_scaling_profile(50.0, 16_000, true, 16_000, 88.0);
    assert_eq!(thermal.tier, "thermal_throttle");
    assert_eq!(thermal.quantization, "Q3_K_S");

    let perf = compute_scaling_profile(25.0, 24_000, true, 16_000, 55.0);
    assert_eq!(perf.tier, "performance");
    assert_eq!(perf.context_window, 16_384);
    assert_eq!(perf.gpu_layers, 99);

    let cpu_bal = compute_scaling_profile(20.0, 12_000, false, 0, 48.0);
    assert_eq!(cpu_bal.tier, "balanced");
    assert_eq!(cpu_bal.gpu_layers, 0);

    let eco = compute_scaling_profile(82.0, 3_000, false, 0, 52.0);
    assert_eq!(eco.tier, "eco");
}

#[test]
fn wasmtime_sandbox_validates_executes_and_blocks_imports() {
    let sandbox = WasmSandbox::new().unwrap();
    let wat = r#"
        (module
          (memory (export "memory") 1)
          (func (export "run") (param $a i64) (param $b i64) (result i64)
            (i64.add (i64.mul (local.get $a) (i64.const 2)) (i64.mul (local.get $b) (i64.const 5)))))
    "#;
    let res = sandbox.validate_and_run(&WasmValidationRequest {
        plugin_name: "text_metrics".to_string(),
        wat_or_wasm_base64: wat.to_string(),
        is_base64_wasm: false,
        entrypoint: "run".to_string(),
        args: vec![10, 4],
        fuel_limit: 50_000,
        max_memory_bytes: 1024 * 1024,
    });
    assert!(res.valid);
    assert!(res.executed);
    assert_eq!(res.return_value, Some(40));
    assert!(res.fuel_consumed > 0);
    assert_eq!(res.sha256_hex.len(), 64);

    // Module trying to import host filesystem/network must be rejected by empty linker.
    let unsafe_wat = r#"
        (module
          (import "env" "shell_exec" (func $exec (param i32)))
          (func (export "run") (result i64) (i64.const 1)))
    "#;
    let blocked = sandbox.validate_and_run(&WasmValidationRequest {
        plugin_name: "unsafe_plugin".to_string(),
        wat_or_wasm_base64: unsafe_wat.to_string(),
        is_base64_wasm: false,
        entrypoint: "run".to_string(),
        args: vec![],
        fuel_limit: 10_000,
        max_memory_bytes: 1024 * 1024,
    });
    assert!(!blocked.executed);
    assert!(blocked.error.is_some());
}

#[test]
fn event_bus_ipc_and_notifications() {
    let bus = EventBus::new(16, 10);
    let mut rx = bus.subscribe();
    bus.emit("test.ping", "unit", EventSeverity::Info, json!({"ok": true}));
    let received = rx.try_recv().unwrap();
    assert_eq!(received.topic, "test.ping");
    assert_eq!(bus.recent(5).len(), 1);

    let env = IpcEnvelope {
        channel: "telemetry".to_string(),
        correlation_id: "cid-1".to_string(),
        payload: json!({"cpu": 12.5}),
    };
    let frame = encode_frame(&env).unwrap();
    let (decoded, consumed) = decode_frame(&frame).unwrap().unwrap();
    assert_eq!(consumed, frame.len());
    assert_eq!(decoded.channel, "telemetry");

    let nb = NotificationBridge::new();
    let item = nb.ingest(
        "Mail".to_string(),
        "Alice".to_string(),
        "Check build".to_string(),
        "Can you check?".to_string(),
        Some("Checking now.".to_string()),
    );
    assert_eq!(item.status, "pending_review");
    let approved = nb.decide(&item.id, true).unwrap();
    assert_eq!(approved.status, "approved_sent");
}

#[test]
fn security_auditor_flags_plaintext_env() {
    let dir = tempdir().unwrap();
    std::fs::write(dir.path().join(".env"), "API_KEY=demo").unwrap();
    let report = run_local_audit(
        dir.path(),
        &dir.path().join("data"),
        &dir.path().join("data/vault.enc.json"),
    );
    assert!(report.checks_run >= 4);
    assert!(report.findings.iter().any(|f| f.id == "PLAINTEXT_ENV_PRESENT"));
    assert!(report.score < 100);
}

#[tokio::test]
async fn api_health_and_telemetry_routes_respond() {
    let dir = tempdir().unwrap();
    let cfg = CoreConfig {
        host: "127.0.0.1".to_string(),
        port: 0,
        python_agent_url: "http://127.0.0.1:59999".to_string(),
        data_dir: dir.path().join("data"),
        workspace_dir: dir.path().to_path_buf(),
        ipc_socket_path: dir.path().join("kaelox.sock"),
        vault_file: dir.path().join("data/vault.enc.json"),
        wasm_plugins_dir: dir.path().join("plugins"),
        p2p_enabled: false,
        telemetry_interval_ms: 1000,
    };
    let state = AppState::build(cfg).unwrap();
    let app = build_router(state);

    let resp = app
        .clone()
        .oneshot(Request::builder().uri("/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.into_body().collect().await.unwrap().to_bytes();
    let v: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(v["service"], "kaelox-core");
    assert_eq!(v["healthy"], true);

    let tele = app
        .oneshot(
            Request::builder()
                .uri("/api/telemetry")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(tele.status(), StatusCode::OK);
}

#[test]
fn vault_rekey_p2p_envelope_and_wasm_fuel_guard() {
    let dir = tempdir().unwrap();
    let vault = ZeroKnowledgeVault::new(dir.path().join("v.enc.json"));
    vault.unlock("old-pass-123").unwrap();
    vault.set_secret("TOKEN", "value-abc-999", "api").unwrap();
    vault.rekey("new-pass-456").unwrap();
    vault.lock();
    assert!(vault.unlock("old-pass-123").is_err());
    vault.unlock("new-pass-456").unwrap();
    assert_eq!(vault.get_secret("TOKEN").unwrap().as_str(), "value-abc-999");

    // P2P encrypted envelope round-trip + tamper rejection
    let p2p = kaelox_core::p2p::P2pSyncManager::new(true);
    let env = p2p.encrypt_envelope(&json!({"note": "lan-sync"})).unwrap();
    let dec = p2p.decrypt_and_record(&env).unwrap();
    assert_eq!(dec["note"], "lan-sync");
    let mut tampered = env.clone();
    tampered.ciphertext_b64.push('A');
    assert!(p2p.decrypt_and_record(&tampered).is_err());

    // Wasmtime infinite loop MUST trap via fuel limit + promotion only saves valid plugins
    let sandbox = WasmSandbox::new().unwrap();
    let loop_wat = r#"(module (func (export "run") (result i64) (loop (br 0)) (i64.const 0)))"#;
    let trapped = sandbox.promote_plugin(
        &WasmValidationRequest {
            plugin_name: "evil_loop".to_string(),
            wat_or_wasm_base64: loop_wat.to_string(),
            is_base64_wasm: false,
            entrypoint: "run".to_string(),
            args: vec![],
            fuel_limit: 2_000,
            max_memory_bytes: 1024 * 1024,
        },
        &dir.path().join("promoted"),
    ).unwrap();
    assert!(!trapped.executed);
    assert!(trapped.error.unwrap().contains("fuel") || trapped.fuel_consumed > 0);
    assert!(!dir.path().join("promoted/evil_loop.wat").exists());

    let ok_wat = r#"(module (func (export "run") (param $a i64) (result i64) (i64.mul (local.get $a) (i64.const 3))))"#;
    let promoted = sandbox.promote_plugin(
        &WasmValidationRequest {
            plugin_name: "triple_ok".to_string(),
            wat_or_wasm_base64: ok_wat.to_string(),
            is_base64_wasm: false,
            entrypoint: "run".to_string(),
            args: vec![7],
            fuel_limit: 20_000,
            max_memory_bytes: 1024 * 1024,
        },
        &dir.path().join("promoted"),
    ).unwrap();
    assert_eq!(promoted.return_value, Some(21));
    assert!(dir.path().join("promoted/triple_ok.manifest.json").exists());
}

#[test]
fn rtx_4070_ti_scaling_and_module_status_contract() {
    use kaelox_core::types::{ModuleState, ModuleStatus};

    // Real RTX 4070 Ti (~12,282 MiB total, ~11,200 MiB free after desktop compositor) must pick performance tier.
    let rtx = compute_scaling_profile(32.0, 20_000, true, 11_200, 62.0);
    assert_eq!(rtx.tier, "performance");
    assert_eq!(rtx.gpu_layers, 99);
    assert_eq!(rtx.max_parallel_agents, 6);

    let st = ModuleStatus {
        name: "live_cam".to_string(),
        enabled: false,
        state: ModuleState::Off,
        device: "cpu".to_string(),
        vram_used_mb: 0,
        vram_budget_mb: 4096,
        detail: "Disabled by default".to_string(),
        last_error: String::new(),
        local_only: true,
    };
    let val = serde_json::to_value(&st).unwrap();
    assert_eq!(val["state"], "OFF");
}

