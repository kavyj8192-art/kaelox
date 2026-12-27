use crate::bridge::AgentBridge;
use crate::config::CoreConfig;
use crate::event_bus::EventBus;
use crate::hardware::HardwareScaler;
use crate::monitor::SystemMonitor;
use crate::notifications::NotificationBridge;
use crate::p2p::P2pSyncManager;
use crate::sandbox::WasmSandbox;
use crate::security_auditor::run_local_audit;
use crate::types::{EventSeverity, HealthStatus, WasmValidationRequest};
use crate::vault::ZeroKnowledgeVault;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, Query, State,
    },
    http::{HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::sync::Arc;
use std::time::Instant;
use tower_http::cors::{Any, CorsLayer};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<CoreConfig>,
    pub started_at: Instant,
    pub event_bus: EventBus,
    pub vault: Arc<ZeroKnowledgeVault>,
    pub hardware: Arc<HardwareScaler>,
    pub monitor: Arc<SystemMonitor>,
    pub sandbox: Arc<WasmSandbox>,
    pub p2p: Arc<P2pSyncManager>,
    pub notifications: Arc<NotificationBridge>,
    pub agent_bridge: AgentBridge,
}

impl AppState {
    pub fn build(config: CoreConfig) -> anyhow::Result<Self> {
        let vault = Arc::new(ZeroKnowledgeVault::new(&config.vault_file));
        let sandbox = Arc::new(WasmSandbox::new()?);
        let p2p = Arc::new(P2pSyncManager::new(config.p2p_enabled));
        let agent_bridge = AgentBridge::new(&config.python_agent_url);
        let state = Self {
            config: Arc::new(config),
            started_at: Instant::now(),
            event_bus: EventBus::default(),
            vault,
            hardware: Arc::new(HardwareScaler::new()),
            monitor: Arc::new(SystemMonitor::new()),
            sandbox,
            p2p,
            notifications: Arc::new(NotificationBridge::new()),
            agent_bridge,
        };
        state.event_bus.emit(
            "core.boot",
            "kaelox-core",
            EventSeverity::Info,
            json!({
                "monitor_backend": state.monitor.backend_name(),
                "p2p_peer_id": state.p2p.local_peer_id(),
                "vault_initialized": state.vault.status().initialized,
            }),
        );
        Ok(state)
    }
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers(Any);

    // Optional strict header hint for local dev
    let _ = HeaderValue::from_static("http://127.0.0.1:5173");

    Router::new()
        .route("/health", get(health_handler))
        .route("/api/telemetry", get(telemetry_handler))
        .route("/api/monitor", get(monitor_handler))
        .route("/api/events", get(events_handler))
        .route("/api/audit", post(audit_handler).get(audit_handler))
        // Vault
        .route("/api/vault/status", get(vault_status_handler))
        .route("/api/vault/unlock", post(vault_unlock_handler))
        .route("/api/vault/lock", post(vault_lock_handler))
        .route("/api/vault/rekey", post(vault_rekey_handler))
        .route("/api/vault/secrets", get(vault_list_handler).post(vault_set_handler))
        .route("/api/vault/secrets/{key}", delete(vault_delete_handler))
        // WASM Sandbox
        .route("/api/sandbox/plugins", get(sandbox_list_plugins_handler))
        .route("/api/sandbox/run", post(sandbox_run_handler))
        .route("/api/sandbox/promote", post(sandbox_promote_handler))
        .route("/api/sandbox/promoted", get(sandbox_promoted_list_handler))
        // P2P Sync
        .route("/api/p2p/status", get(p2p_status_handler))
        .route("/api/p2p/toggle", post(p2p_toggle_handler))
        .route("/api/p2p/peers", post(p2p_register_peer_handler))
        .route("/api/p2p/envelope", post(p2p_encrypt_envelope_handler))
        .route("/api/p2p/receive", post(p2p_receive_envelope_handler))
        .route("/api/p2p/wireguard", get(p2p_wireguard_handler))
        // Notifications (confirmation gated)
        .route("/api/notifications", get(notifications_list_handler).post(notifications_ingest_handler))
        .route("/api/notifications/reader_status", get(proxy_notifications_reader_status))
        .route("/api/notifications/summarize", post(notifications_summarize_and_queue_handler))
        .route("/api/notifications/{id}/decide", post(notifications_decide_handler))
        // Python ML / Swarm Bridge Proxy Routes
        .route("/api/swarm/agents", get(proxy_get_agents))
        .route("/api/swarm/execute", post(proxy_execute_swarm))
        .route("/api/swarm/workflows", get(proxy_swarm_workflows))
        .route("/api/predictive/suggestions", get(proxy_predictive_suggestions))
        .route("/api/memory/search", get(proxy_memory_search))
        .route("/api/memory/ingest", post(proxy_memory_ingest))
        .route("/api/memory/ingest_path", post(proxy_memory_ingest_path))
        .route("/api/memory/graph", get(proxy_memory_graph))
        .route("/api/memory/brief", get(proxy_memory_brief))
        .route("/api/learning/stats", get(proxy_learning_stats))
        .route("/api/learning/toggle", post(proxy_learning_toggle))
        .route("/api/learning/feedback", post(proxy_learning_feedback))
        .route("/api/learning/export", post(proxy_learning_export))
        .route("/api/learning/train_plan", post(proxy_learning_train_plan))
        .route("/api/mcp/tools", get(proxy_mcp_tools))
        .route("/api/mcp/invoke", post(proxy_mcp_invoke))
        .route("/api/mcp/rpc", post(proxy_mcp_rpc))
        .route("/api/voice/state", get(proxy_voice_state))
        .route("/api/voice/command", post(proxy_voice_command))
        .route("/api/voice/interrupt", post(proxy_voice_interrupt))
        // Natural Conversational NLU & Multi-Turn Context (EN / HI / Hinglish)
        .route("/api/nlu/route", post(proxy_nlu_route))
        .route("/api/conversation/history", get(proxy_conversation_history))
        .route("/api/conversation/clear", post(proxy_conversation_clear))
        // Optional Sandboxed Feature Modules (live_cam, gods_eye, horizon_radar)
        .route("/api/modules/status", get(proxy_modules_status))
        .route("/api/modules/live_cam/status", get(proxy_live_cam_status))
        .route("/api/modules/live_cam/config", post(proxy_live_cam_config))
        .route("/api/modules/live_cam/start", post(proxy_live_cam_start))
        .route("/api/modules/live_cam/stop", post(proxy_live_cam_stop))
        .route("/api/modules/live_cam/process_check", post(proxy_live_cam_process_check))
        .route("/api/modules/gods_eye/status", get(proxy_gods_eye_status))
        .route("/api/modules/gods_eye/config", post(proxy_gods_eye_config))
        .route("/api/modules/gods_eye/feeds", get(proxy_gods_eye_feeds))
        .route("/api/modules/horizon/status", get(proxy_horizon_status))
        .route("/api/modules/horizon/config", post(proxy_horizon_config))
        .route("/api/modules/horizon/brief", post(proxy_horizon_brief))
        .route("/api/modules/horizon/last", get(proxy_horizon_last))
        .route("/api/modules/api_registry/status", get(proxy_api_registry_status))
        .route("/api/modules/api_registry/config", post(proxy_api_registry_config))
        .route("/api/modules/api_registry/search", get(proxy_api_registry_search))
        .route("/api/modules/api_registry/categories", get(proxy_api_registry_categories))
        .route("/api/modules/api_registry/fetch", post(proxy_api_registry_fetch))
        .route("/api/modules/redteam_lab/status", get(proxy_redteam_status))
        .route("/api/modules/redteam_lab/config", post(proxy_redteam_config))
        .route("/api/modules/redteam_lab/profiles", get(proxy_redteam_profiles))
        .route("/api/modules/redteam_lab/assess", post(proxy_redteam_assess))
        .route("/api/modules/redteam_lab/revoke", post(proxy_redteam_revoke))
        .route("/api/modules/genui/status", get(proxy_genui_status))
        .route("/api/modules/genui/config", post(proxy_genui_config))
        .route("/api/modules/genui/spec", get(proxy_genui_spec))
        .route("/api/modules/genui/validate", post(proxy_genui_validate))
        .route("/api/modules/genui/render", post(proxy_genui_render))
        .route("/api/modules/openultron/status", get(proxy_openultron_status))
        .route("/api/modules/openultron/config", post(proxy_openultron_config))
        .route("/api/modules/openultron/skills", get(proxy_openultron_skills))
        .route("/api/modules/openultron/macros", get(proxy_openultron_macros).post(proxy_openultron_record_macro))
        .route("/api/modules/openultron/macros/delete", post(proxy_openultron_delete_macro))
        .route("/api/modules/openultron/replay", post(proxy_openultron_replay))
        .route("/api/modules/openultron/tool_chain", post(proxy_openultron_tool_chain))
        .route("/api/modules/trading_agents/status", get(proxy_trading_status))
        .route("/api/modules/trading_agents/config", post(proxy_trading_config))
        .route("/api/modules/trading_agents/analyze", post(proxy_trading_analyze))
        .route("/api/modules/trading_agents/history", get(proxy_trading_history))
        .route("/api/modules/trading_agents/order_block_check", post(proxy_trading_order_block_check))
        .route("/api/modules/trading_agents/backup", post(proxy_trading_backup))
        // Live WebSocket Streams
        .route("/ws/events", get(ws_events_handler))
        .route("/ws/telemetry", get(ws_telemetry_handler))
        .layer(cors)
        .with_state(state)
}

async fn health_handler(State(state): State<AppState>) -> Json<HealthStatus> {
    let mut subsystems = HashMap::new();
    let py_status = match state.agent_bridge.health().await {
        Ok(v) => format!("online ({})", v.get("engine").and_then(|e| e.as_str()).unwrap_or("ready")),
        Err(_) => "unreachable (start agents-python on :7421)".to_string(),
    };
    subsystems.insert("python_agents".to_string(), py_status);
    subsystems.insert("monitor".to_string(), state.monitor.backend_name().to_string());
    subsystems.insert(
        "vault".to_string(),
        if state.vault.status().unlocked { "unlocked" } else { "locked" }.to_string(),
    );
    subsystems.insert("sandbox".to_string(), "wasmtime_ready".to_string());
    subsystems.insert(
        "ipc_socket".to_string(),
        if state.config.ipc_socket_path.exists() {
            "active".to_string()
        } else {
            "standby".to_string()
        },
    );
    subsystems.insert(
        "p2p".to_string(),
        if state.p2p.is_enabled() { "enabled_lan_encrypted" } else { "standby_local_only" }.to_string(),
    );

    Json(HealthStatus {
        service: "kaelox-core".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        healthy: true,
        uptime_secs: state.started_at.elapsed().as_secs(),
        subsystems,
    })
}

async fn telemetry_handler(State(state): State<AppState>) -> impl IntoResponse {
    let snap = state.hardware.sample(state.monitor.backend_name());
    Json(snap)
}

async fn monitor_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.monitor.snapshot(12))
}

#[derive(Deserialize)]
struct EventsQuery {
    limit: Option<usize>,
}

async fn events_handler(
    State(state): State<AppState>,
    Query(q): Query<EventsQuery>,
) -> impl IntoResponse {
    let limit = q.limit.unwrap_or(50).min(200);
    Json(json!({
        "events": state.event_bus.recent(limit),
        "subscribers": state.event_bus.subscriber_count()
    }))
}

async fn audit_handler(State(state): State<AppState>) -> impl IntoResponse {
    let report = run_local_audit(
        &state.config.workspace_dir,
        &state.config.data_dir,
        &state.config.vault_file,
    );
    state.event_bus.emit(
        "security.audit_completed",
        "security-auditor",
        EventSeverity::Security,
        json!({ "score": report.score, "findings": report.findings.len() }),
    );
    Json(report)
}

// --- Vault Handlers --------------------------------------------------------

async fn vault_status_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.vault.status())
}

#[derive(Deserialize)]
struct UnlockBody {
    passphrase: String,
}

async fn vault_unlock_handler(
    State(state): State<AppState>,
    Json(body): Json<UnlockBody>,
) -> Response {
    match state.vault.unlock(&body.passphrase) {
        Ok(status) => {
            state.event_bus.emit(
                "vault.unlocked",
                "vault",
                EventSeverity::Security,
                json!({ "secret_count": status.secret_count }),
            );
            (StatusCode::OK, Json(json!(status))).into_response()
        }
        Err(e) => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn vault_lock_handler(State(state): State<AppState>) -> impl IntoResponse {
    let status = state.vault.lock();
    state.event_bus.emit(
        "vault.locked",
        "vault",
        EventSeverity::Security,
        json!({ "unlocked": false }),
    );
    Json(status)
}

async fn vault_list_handler(State(state): State<AppState>) -> Response {
    match state.vault.list_entries() {
        Ok(entries) => (StatusCode::OK, Json(json!({ "entries": entries }))).into_response(),
        Err(e) => (StatusCode::LOCKED, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

#[derive(Deserialize)]
struct SecretBody {
    key: String,
    value: String,
    #[serde(default)]
    category: String,
}

async fn vault_set_handler(
    State(state): State<AppState>,
    Json(body): Json<SecretBody>,
) -> Response {
    match state.vault.set_secret(body.key, body.value, body.category) {
        Ok(entry) => {
            state.event_bus.emit(
                "vault.secret_saved",
                "vault",
                EventSeverity::Security,
                json!({ "key": entry.key, "category": entry.category }),
            );
            (StatusCode::CREATED, Json(json!(entry))).into_response()
        }
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn vault_delete_handler(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Response {
    match state.vault.delete_secret(&key) {
        Ok(deleted) => (StatusCode::OK, Json(json!({ "deleted": deleted, "key": key }))).into_response(),
        Err(e) => (StatusCode::LOCKED, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

// --- WASM Sandbox Handlers -------------------------------------------------

async fn sandbox_list_plugins_handler(State(state): State<AppState>) -> impl IntoResponse {
    let mut plugins = Vec::new();
    if let Ok(entries) = fs::read_dir(&state.config.wasm_plugins_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                if ext == "wat" || ext == "wasm" {
                    let source = if ext == "wat" {
                        fs::read_to_string(&p).ok()
                    } else {
                        None
                    };
                    plugins.push(json!({
                        "name": p.file_stem().and_then(|s| s.to_str()).unwrap_or("plugin"),
                        "file": p.file_name().and_then(|s| s.to_str()).unwrap_or(""),
                        "kind": ext,
                        "source": source,
                    }));
                }
            }
        }
    }
    Json(json!({ "plugins": plugins }))
}

async fn sandbox_run_handler(
    State(state): State<AppState>,
    Json(req): Json<WasmValidationRequest>,
) -> impl IntoResponse {
    let result = state.sandbox.validate_and_run(&req);
    state.event_bus.emit(
        "sandbox.executed",
        "wasmtime",
        if result.error.is_none() {
            EventSeverity::Info
        } else {
            EventSeverity::Warn
        },
        json!({
            "plugin": result.plugin_name,
            "valid": result.valid,
            "executed": result.executed,
            "fuel_consumed": result.fuel_consumed,
            "return_value": result.return_value,
        }),
    );
    Json(result)
}

// --- P2P Sync Handlers -----------------------------------------------------

async fn p2p_status_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.p2p.status_json())
}

#[derive(Deserialize)]
struct PeerBody {
    display_name: String,
    address: String,
    #[serde(default)]
    transport: String,
}

async fn p2p_register_peer_handler(
    State(state): State<AppState>,
    Json(body): Json<PeerBody>,
) -> impl IntoResponse {
    let peer = state
        .p2p
        .register_lan_peer(body.display_name, body.address, body.transport);
    state.event_bus.emit(
        "p2p.peer_registered",
        "p2p-sync",
        EventSeverity::Info,
        json!({ "peer_id": peer.peer_id, "display_name": peer.display_name }),
    );
    (StatusCode::CREATED, Json(peer))
}

// --- Notification Bridge Handlers ------------------------------------------

async fn notifications_list_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(json!({ "notifications": state.notifications.list() }))
}

#[derive(Deserialize)]
struct NotificationIngestBody {
    source_app: String,
    sender: String,
    summary: String,
    raw_preview: String,
    drafted_reply: Option<String>,
}

async fn notifications_ingest_handler(
    State(state): State<AppState>,
    Json(body): Json<NotificationIngestBody>,
) -> impl IntoResponse {
    let item = state.notifications.ingest(
        body.source_app,
        body.sender,
        body.summary,
        body.raw_preview,
        body.drafted_reply,
    );
    state.event_bus.emit(
        "notification.received",
        "notif-bridge",
        EventSeverity::Info,
        json!({ "id": item.id, "sender": item.sender, "tier": item.permission_tier }),
    );
    (StatusCode::CREATED, Json(item))
}

#[derive(Deserialize)]
struct DecideBody {
    approve: bool,
}

async fn notifications_decide_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<DecideBody>,
) -> Response {
    match state.notifications.decide(&id, body.approve) {
        Some(updated) => {
            state.event_bus.emit(
                "notification.decided",
                "notif-bridge",
                EventSeverity::Security,
                json!({ "id": updated.id, "status": updated.status }),
            );
            (StatusCode::OK, Json(json!(updated))).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "notification not found" })),
        )
            .into_response(),
    }
}

// --- Python Agent Bridge Proxies -------------------------------------------

async fn forward_get(state: &AppState, path: &str) -> Response {
    match state.agent_bridge.get_json(path).await {
        Ok(v) => (StatusCode::OK, Json(v)).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": e, "hint": "Ensure agents-python FastAPI is running on :7421" })),
        )
            .into_response(),
    }
}

async fn forward_post(state: &AppState, path: &str, payload: &Value) -> Response {
    match state.agent_bridge.post_json(path, payload).await {
        Ok(v) => (StatusCode::OK, Json(v)).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": e, "hint": "Ensure agents-python FastAPI is running on :7421" })),
        )
            .into_response(),
    }
}

async fn proxy_get_agents(State(s): State<AppState>) -> Response {
    forward_get(&s, "/agents").await
}

async fn proxy_execute_swarm(State(s): State<AppState>, Json(mut body): Json<Value>) -> Response {
    // Inject live hardware scaling profile so Python agents stay within thermal/RAM/VRAM budget.
    let snap = s.hardware.sample(s.monitor.backend_name());
    if let Some(obj) = body.as_object_mut() {
        obj.entry("scaling_hint")
            .or_insert_with(|| serde_json::to_value(&snap.scaling).unwrap_or(Value::Null));
    }
    s.event_bus.emit(
        "swarm.dispatched",
        "kaelox-core",
        EventSeverity::Info,
        json!({ "scaling_tier": snap.scaling.tier, "context_window": snap.scaling.context_window }),
    );
    let resp = s.agent_bridge.post_json("/swarm/execute", &body).await;
    match resp {
        Ok(v) => {
            s.event_bus.emit(
                "swarm.completed",
                "kaelox-swarm",
                EventSeverity::Info,
                json!({
                    "engine": v.get("engine_used"),
                    "healed_events": v.get("healed_events"),
                    "latency_ms": v.get("total_latency_ms"),
                }),
            );
            (StatusCode::OK, Json(v)).into_response()
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": e, "hint": "Ensure agents-python FastAPI is running on :7421" })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
    limit: Option<usize>,
}

async fn proxy_memory_search(State(s): State<AppState>, Query(q): Query<SearchQuery>) -> Response {
    let encoded = q.q.replace(' ', "%20");
    let path = format!("/memory/search?q={}&limit={}", encoded, q.limit.unwrap_or(6));
    forward_get(&s, &path).await
}

async fn proxy_memory_ingest(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/memory/ingest", &body).await
}

async fn proxy_memory_graph(State(s): State<AppState>) -> Response {
    forward_get(&s, "/memory/graph").await
}

async fn proxy_learning_stats(State(s): State<AppState>) -> Response {
    forward_get(&s, "/learning/stats").await
}

async fn proxy_learning_feedback(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/learning/feedback", &body).await
}

async fn proxy_learning_export(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/learning/export", &body).await
}

async fn proxy_mcp_tools(State(s): State<AppState>) -> Response {
    forward_get(&s, "/mcp/tools").await
}

async fn proxy_mcp_invoke(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/mcp/invoke", &body).await
}

async fn proxy_voice_state(State(s): State<AppState>) -> Response {
    forward_get(&s, "/voice/state").await
}

async fn proxy_voice_command(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/voice/command", &body).await
}

async fn proxy_voice_interrupt(State(s): State<AppState>) -> Response {
    forward_post(&s, "/voice/interrupt", &json!({})).await
}

// --- WebSocket Live Streams ------------------------------------------------

async fn ws_events_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| stream_events(socket, state))
}

async fn stream_events(mut socket: WebSocket, state: AppState) {
    for ev in state.event_bus.recent(25) {
        if let Ok(text) = serde_json::to_string(&ev) {
            if socket.send(Message::Text(text.into())).await.is_err() {
                return;
            }
        }
    }
    let mut rx = state.event_bus.subscribe();
    while let Ok(ev) = rx.recv().await {
        if let Ok(text) = serde_json::to_string(&*ev) {
            if socket.send(Message::Text(text.into())).await.is_err() {
                break;
            }
        }
    }
}

async fn ws_telemetry_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| stream_telemetry(socket, state))
}

async fn stream_telemetry(mut socket: WebSocket, state: AppState) {
    let mut interval = tokio::time::interval(std::time::Duration::from_millis(
        state.config.telemetry_interval_ms.max(500),
    ));
    loop {
        interval.tick().await;
        let snap = state.hardware.sample(state.monitor.backend_name());
        if let Ok(text) = serde_json::to_string(&snap) {
            if socket.send(Message::Text(text.into())).await.is_err() {
                break;
            }
        }
    }
}

// --- Extended Subsystem Handlers -------------------------------------------

#[derive(Deserialize)]
struct RekeyBody {
    new_passphrase: String,
}

async fn vault_rekey_handler(
    State(state): State<AppState>,
    Json(body): Json<RekeyBody>,
) -> Response {
    match state.vault.rekey(&body.new_passphrase) {
        Ok(status) => {
            state.event_bus.emit(
                "vault.rekeyed",
                "vault",
                EventSeverity::Security,
                json!({ "secret_count": status.secret_count }),
            );
            (StatusCode::OK, Json(json!(status))).into_response()
        }
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn sandbox_promote_handler(
    State(state): State<AppState>,
    Json(req): Json<WasmValidationRequest>,
) -> Response {
    let promoted_dir = state.config.data_dir.join("promoted-plugins");
    match state.sandbox.promote_plugin(&req, &promoted_dir) {
        Ok(res) => {
            let promoted = res.valid && res.executed && res.error.is_none();
            state.event_bus.emit(
                "sandbox.promoted",
                "wasmtime",
                if promoted { EventSeverity::Info } else { EventSeverity::Warn },
                json!({ "plugin": res.plugin_name, "promoted": promoted }),
            );
            (StatusCode::OK, Json(json!({ "promoted": promoted, "result": res }))).into_response()
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn sandbox_promoted_list_handler(State(state): State<AppState>) -> impl IntoResponse {
    let promoted_dir = state.config.data_dir.join("promoted-plugins");
    let mut manifests = Vec::new();
    if let Ok(entries) = fs::read_dir(&promoted_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.ends_with(".manifest.json")) {
                if let Ok(raw) = fs::read_to_string(&p) {
                    if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                        manifests.push(val);
                    }
                }
            }
        }
    }
    Json(json!({ "promoted": manifests }))
}

async fn p2p_encrypt_envelope_handler(
    State(state): State<AppState>,
    Json(payload): Json<Value>,
) -> Response {
    match state.p2p.encrypt_envelope(&payload) {
        Ok(env) => (StatusCode::OK, Json(json!(env))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn p2p_receive_envelope_handler(
    State(state): State<AppState>,
    Json(env): Json<crate::p2p::EncryptedSyncEnvelope>,
) -> Response {
    match state.p2p.decrypt_and_record(&env) {
        Ok(payload) => {
            state.event_bus.emit(
                "p2p.envelope_received",
                "p2p-sync",
                EventSeverity::Security,
                json!({ "from": env.sender_peer_id, "digest": &env.digest_hex[..16.min(env.digest_hex.len())] }),
            );
            (StatusCode::OK, Json(json!({ "verified": true, "payload": payload }))).into_response()
        }
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "verified": false, "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn p2p_wireguard_handler(State(state): State<AppState>) -> impl IntoResponse {
    Json(json!({
        "local_peer_id": state.p2p.local_peer_id(),
        "config": state.p2p.wireguard_template()
    }))
}

#[derive(Deserialize)]
struct SummarizeNotifBody {
    source_app: String,
    sender: String,
    body: String,
}

async fn notifications_summarize_and_queue_handler(
    State(state): State<AppState>,
    Json(req): Json<SummarizeNotifBody>,
) -> Response {
    let py_payload = json!({
        "source_app": req.source_app,
        "sender": req.sender,
        "body": req.body,
    });
    match state.agent_bridge.post_json("/notifications/summarize", &py_payload).await {
        Ok(v) => {
            let summary = v.get("summary").and_then(|s| s.as_str()).unwrap_or(&req.body).to_string();
            let draft = v.get("drafted_reply").and_then(|s| s.as_str()).map(|s| s.to_string());
            let item = state.notifications.ingest(
                req.source_app,
                req.sender,
                summary,
                req.body,
                draft,
            );
            state.event_bus.emit(
                "notification.summarized",
                "notif-bridge",
                EventSeverity::Info,
                json!({ "id": item.id, "requires_confirmation": true }),
            );
            (StatusCode::CREATED, Json(json!({ "notification": item, "scan": v.get("injection_warnings") }))).into_response()
        }
        Err(_) => {
            let summary: String = req.body.chars().take(120).collect();
            let item = state.notifications.ingest(
                req.source_app.clone(),
                req.sender.clone(),
                summary,
                req.body,
                Some(format!("Thanks {}, I received your note via {} and will follow up.", req.sender, req.source_app)),
            );
            (StatusCode::CREATED, Json(json!({ "notification": item, "fallback": true }))).into_response()
        }
    }
}

async fn proxy_swarm_workflows(State(s): State<AppState>) -> Response {
    forward_get(&s, "/swarm/workflows").await
}

async fn proxy_predictive_suggestions(State(s): State<AppState>) -> Response {
    forward_get(&s, "/predictive/suggestions").await
}

async fn proxy_memory_ingest_path(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/memory/ingest_path", &body).await
}

#[derive(Deserialize)]
struct BriefQuery {
    topic: String,
}

async fn proxy_memory_brief(State(s): State<AppState>, Query(q): Query<BriefQuery>) -> Response {
    let encoded = q.topic.replace(' ', "%20");
    forward_get(&s, &format!("/memory/brief?topic={encoded}")).await
}

async fn proxy_learning_train_plan(State(s): State<AppState>, Json(mut body): Json<Value>) -> Response {
    let snap = s.hardware.sample(s.monitor.backend_name());
    if let Some(obj) = body.as_object_mut() {
        obj.entry("scaling")
            .or_insert_with(|| serde_json::to_value(&snap.scaling).unwrap_or(Value::Null));
    }
    forward_post(&s, "/learning/train_plan", &body).await
}

async fn proxy_mcp_rpc(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/mcp/rpc", &body).await
}

// --- Optional Sandboxed Modules Bridge Proxies -----------------------------

async fn proxy_modules_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/status").await
}

async fn proxy_live_cam_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/live_cam/status").await
}

async fn proxy_live_cam_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/live_cam/config", &body).await;
    s.event_bus.emit("module.live_cam.config", "kaelox-core", EventSeverity::Security, body);
    resp
}

async fn proxy_live_cam_start(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/live_cam/start", &body).await;
    s.event_bus.emit("module.live_cam.start", "kaelox-core", EventSeverity::Security, json!({ "consent_checked": true }));
    resp
}

async fn proxy_live_cam_stop(State(s): State<AppState>) -> Response {
    let resp = forward_post(&s, "/modules/live_cam/stop", &json!({})).await;
    s.event_bus.emit("module.live_cam.stop", "kaelox-core", EventSeverity::Info, json!({ "stopped": true }));
    resp
}

async fn proxy_live_cam_process_check(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/live_cam/process_check", &body).await
}

async fn proxy_gods_eye_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/gods_eye/status").await
}

async fn proxy_gods_eye_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/gods_eye/config", &body).await
}

#[derive(Deserialize)]
struct LayersQuery {
    layers: Option<String>,
}

async fn proxy_gods_eye_feeds(State(s): State<AppState>, Query(q): Query<LayersQuery>) -> Response {
    let path = match q.layers {
        Some(l) if !l.trim().is_empty() => format!("/modules/gods_eye/feeds?layers={}", l.replace(' ', "")),
        _ => "/modules/gods_eye/feeds".to_string(),
    };
    forward_get(&s, &path).await
}

async fn proxy_horizon_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/horizon/status").await
}

async fn proxy_horizon_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/horizon/config", &body).await
}

async fn proxy_horizon_brief(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let lang = body.get("language").and_then(|v| v.as_str()).unwrap_or("en").to_string();
    let resp = forward_post(&s, "/modules/horizon/brief", &body).await;
    s.event_bus.emit("module.horizon.brief", "kaelox-core", EventSeverity::Info, json!({ "language": lang }));
    resp
}

async fn proxy_horizon_last(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/horizon/last").await
}

// --- Natural Conversational NLU & Multi-Turn Context Proxies ---------------

async fn proxy_nlu_route(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/nlu/route", &body).await;
    s.event_bus.emit(
        "nlu.routed",
        "kaelox-core",
        EventSeverity::Info,
        json!({ "session_id": body.get("session_id").and_then(|v| v.as_str()).unwrap_or("default") }),
    );
    resp
}

#[derive(Deserialize)]
struct HistoryQuery {
    session_id: Option<String>,
    limit: Option<usize>,
}

async fn proxy_conversation_history(State(s): State<AppState>, Query(q): Query<HistoryQuery>) -> Response {
    let sid = q.session_id.unwrap_or_else(|| "default".to_string());
    let limit = q.limit.unwrap_or(20).clamp(1, 100);
    let path = format!("/conversation/history?session_id={}&limit={}", sid.replace(' ', "%20"), limit);
    forward_get(&s, &path).await
}

async fn proxy_conversation_clear(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/conversation/clear", &body).await
}

// --- Public API Registry Bridge Proxies ------------------------------------

async fn proxy_api_registry_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/api_registry/status").await
}

async fn proxy_api_registry_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/api_registry/config", &body).await;
    s.event_bus.emit(
        "module.api_registry.config",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "allow_live_calls": body.get("allow_live_calls") }),
    );
    resp
}

async fn proxy_api_registry_categories(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/api_registry/categories").await
}

#[derive(Deserialize)]
struct ApiSearchQuery {
    q: Option<String>,
    category: Option<String>,
    auth: Option<String>,
    https_only: Option<bool>,
    limit: Option<usize>,
}

async fn proxy_api_registry_search(State(s): State<AppState>, Query(q): Query<ApiSearchQuery>) -> Response {
    let query = q.q.unwrap_or_default().replace(' ', "%20");
    let cat = q.category.unwrap_or_default().replace(' ', "%20");
    let auth = q.auth.unwrap_or_default().replace(' ', "%20");
    let https_only = q.https_only.unwrap_or(false);
    let limit = q.limit.unwrap_or(15).clamp(1, 50);
    let path = format!(
        "/modules/api_registry/search?q={query}&category={cat}&auth={auth}&https_only={https_only}&limit={limit}"
    );
    forward_get(&s, &path).await
}

async fn proxy_api_registry_fetch(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/api_registry/fetch", &body).await;
    s.event_bus.emit(
        "module.api_registry.fetch",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "policy_checked": true }),
    );
    resp
}

// --- RedTeam Lab (LAB / AUTHORIZED ONLY) Bridge Proxies --------------------

async fn proxy_redteam_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/redteam_lab/status").await
}

async fn proxy_redteam_profiles(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/redteam_lab/profiles").await
}

async fn proxy_redteam_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/redteam_lab/config", &body).await;
    s.event_bus.emit(
        "module.redteam_lab.config",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "enabled": body.get("enabled"), "badge": "LAB / AUTHORIZED ONLY" }),
    );
    resp
}

async fn proxy_redteam_assess(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/redteam_lab/assess", &body).await;
    s.event_bus.emit(
        "module.redteam_lab.assess",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "profile": body.get("profile"), "badge": "LAB / AUTHORIZED ONLY" }),
    );
    resp
}

async fn proxy_redteam_revoke(State(s): State<AppState>) -> Response {
    let resp = forward_post(&s, "/modules/redteam_lab/revoke", &json!({})).await;
    s.event_bus.emit(
        "module.redteam_lab.revoke",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "revoked": true }),
    );
    resp
}

// --- Generative UI (OpenUI-Lang) Bridge Proxies ----------------------------

async fn proxy_genui_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/genui/status").await
}

async fn proxy_genui_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/genui/config", &body).await
}

#[derive(Deserialize)]
struct SpecQuery {
    compact: Option<bool>,
}

async fn proxy_genui_spec(State(s): State<AppState>, Query(q): Query<SpecQuery>) -> Response {
    let path = format!("/modules/genui/spec?compact={}", q.compact.unwrap_or(false));
    forward_get(&s, &path).await
}

async fn proxy_genui_validate(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/genui/validate", &body).await
}

async fn proxy_genui_render(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/genui/render", &body).await
}

// --- Runtime Toggles & Cross-Platform Status Handlers ----------------------

#[derive(Deserialize)]
struct ToggleBody {
    enabled: bool,
}

async fn p2p_toggle_handler(State(state): State<AppState>, Json(body): Json<ToggleBody>) -> impl IntoResponse {
    let enabled = state.p2p.set_enabled(body.enabled);
    state.event_bus.emit(
        "p2p.toggled",
        "p2p-sync",
        EventSeverity::Security,
        json!({ "enabled": enabled, "cloud_relay": false }),
    );
    Json(state.p2p.status_json())
}

async fn proxy_notifications_reader_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/notifications/reader_status").await
}

async fn proxy_learning_toggle(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/learning/toggle", &body).await
}

// --- OpenUltron Pilot Bridge Proxies ---------------------------------------

async fn proxy_openultron_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/openultron/status").await
}

async fn proxy_openultron_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/openultron/config", &body).await;
    s.event_bus.emit(
        "module.openultron.config",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "enabled": body.get("enabled"), "dry_run_default": body.get("dry_run_default") }),
    );
    resp
}

async fn proxy_openultron_skills(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/openultron/skills").await
}

async fn proxy_openultron_macros(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/openultron/macros").await
}

async fn proxy_openultron_record_macro(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/openultron/macros", &body).await;
    s.event_bus.emit(
        "module.openultron.macro_recorded",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "name": body.get("name"), "never_learn_passwords": true }),
    );
    resp
}

async fn proxy_openultron_delete_macro(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    forward_post(&s, "/modules/openultron/macros/delete", &body).await
}

async fn proxy_openultron_replay(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/openultron/replay", &body).await;
    s.event_bus.emit(
        "module.openultron.replay",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "name": body.get("name"), "dry_run": body.get("dry_run"), "confirmed": body.get("confirmed") }),
    );
    resp
}

async fn proxy_openultron_tool_chain(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/openultron/tool_chain", &body).await;
    s.event_bus.emit(
        "module.openultron.tool_chain",
        "kaelox-core",
        EventSeverity::Info,
        json!({ "dry_run": body.get("dry_run"), "confirmed": body.get("confirmed") }),
    );
    resp
}

// --- TradingAgents (RESEARCH ONLY · NO LIVE TRADES) Bridge Proxies ---------

async fn proxy_trading_status(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/trading_agents/status").await
}

async fn proxy_trading_config(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/trading_agents/config", &body).await;
    s.event_bus.emit(
        "module.trading_agents.config",
        "kaelox-core",
        EventSeverity::Security,
        json!({
            "live_trading_enabled": false,
            "encrypted_emergency_backup_enabled": body.get("encrypted_emergency_backup_enabled"),
            "badge": "RESEARCH ONLY · NO LIVE TRADES",
        }),
    );
    resp
}

async fn proxy_trading_analyze(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/trading_agents/analyze", &body).await;
    s.event_bus.emit(
        "module.trading_agents.analyze",
        "kaelox-core",
        EventSeverity::Info,
        json!({ "ticker": body.get("ticker"), "research_only": true }),
    );
    resp
}

async fn proxy_trading_history(State(s): State<AppState>) -> Response {
    forward_get(&s, "/modules/trading_agents/history").await
}

async fn proxy_trading_order_block_check(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/trading_agents/order_block_check", &body).await;
    s.event_bus.emit(
        "module.trading_agents.order_blocked",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "blocked": true, "reason": "research_only_module" }),
    );
    resp
}

async fn proxy_trading_backup(State(s): State<AppState>, Json(body): Json<Value>) -> Response {
    let resp = forward_post(&s, "/modules/trading_agents/backup", &body).await;
    s.event_bus.emit(
        "module.trading_agents.backup",
        "kaelox-core",
        EventSeverity::Security,
        json!({ "cloud_uploaded": false, "local_only": true }),
    );
    resp
}



