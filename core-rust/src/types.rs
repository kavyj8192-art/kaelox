use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PermissionTier {
    Allowed,
    ConfirmRequired,
    ExplicitHighImpact,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EventSeverity {
    Debug,
    Info,
    Warn,
    Error,
    Security,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KaeloxEvent {
    pub id: String,
    pub correlation_id: String,
    pub topic: String,
    pub source: String,
    pub severity: EventSeverity,
    pub timestamp_ms: i64,
    pub payload: serde_json::Value,
}

impl KaeloxEvent {
    pub fn new(
        topic: impl Into<String>,
        source: impl Into<String>,
        severity: EventSeverity,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            correlation_id: Uuid::new_v4().to_string(),
            topic: topic.into(),
            source: source.into(),
            severity,
            timestamp_ms: Utc::now().timestamp_millis(),
            payload,
        }
    }

    pub fn with_correlation(mut self, correlation_id: impl Into<String>) -> Self {
        self.correlation_id = correlation_id.into();
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthStatus {
    pub service: String,
    pub version: String,
    pub healthy: bool,
    pub uptime_secs: u64,
    pub subsystems: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScalingProfile {
    pub tier: String,
    pub context_window: u32,
    pub quantization: String,
    pub gpu_layers: u32,
    pub max_parallel_agents: u32,
    pub recommended_model: String,
    pub rationale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetrySnapshot {
    pub timestamp_ms: i64,
    pub cpu_percent: f32,
    pub cpu_cores: u32,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub gpu_available: bool,
    pub gpu_name: String,
    pub gpu_util_percent: f32,
    pub vram_used_mb: u64,
    pub vram_total_mb: u64,
    pub thermal_celsius: f32,
    pub monitor_backend: String,
    pub process_count: usize,
    pub load_avg_1m: f64,
    pub scaling: ScalingProfile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessMetric {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f32,
    pub memory_mb: f64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkStat {
    pub interface: String,
    pub rx_bytes: u64,
    pub tx_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemMonitorReport {
    pub timestamp_ms: i64,
    pub backend: String,
    pub ebpf_available: bool,
    pub ebpf_reason: String,
    pub top_processes: Vec<ProcessMetric>,
    pub network_interfaces: Vec<NetworkStat>,
    pub anomaly_alerts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub secret_count: usize,
    pub cipher: String,
    pub kdf: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSecretEntry {
    pub key: String,
    pub category: String,
    pub updated_at_ms: i64,
    pub masked_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmValidationRequest {
    pub plugin_name: String,
    pub wat_or_wasm_base64: String,
    #[serde(default)]
    pub is_base64_wasm: bool,
    #[serde(default = "default_entrypoint")]
    pub entrypoint: String,
    #[serde(default)]
    pub args: Vec<i64>,
    #[serde(default = "default_fuel")]
    pub fuel_limit: u64,
    #[serde(default = "default_memory")]
    pub max_memory_bytes: u64,
}

fn default_entrypoint() -> String {
    "run".to_string()
}

fn default_fuel() -> u64 {
    100_000
}

fn default_memory() -> u64 {
    4 * 1024 * 1024
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmValidationResult {
    pub plugin_name: String,
    pub valid: bool,
    pub executed: bool,
    pub return_value: Option<i64>,
    pub fuel_consumed: u64,
    pub memory_peak_bytes: u64,
    pub sha256_hex: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityFinding {
    pub id: String,
    pub severity: String,
    pub category: String,
    pub target: String,
    pub summary: String,
    pub remediation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditReport {
    pub timestamp_ms: i64,
    pub scope: String,
    pub checks_run: u32,
    pub score: u32,
    pub findings: Vec<SecurityFinding>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeerNode {
    pub peer_id: String,
    pub display_name: String,
    pub address: String,
    pub transport: String,
    pub encrypted: bool,
    pub last_seen_ms: i64,
    pub sync_state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationItem {
    pub id: String,
    pub source_app: String,
    pub sender: String,
    pub summary: String,
    pub raw_preview: String,
    pub drafted_reply: Option<String>,
    pub permission_tier: PermissionTier,
    pub status: String, // pending_review | approved_sent | dismissed
    pub received_at_ms: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ModuleState {
    Off,
    Idle,
    Online,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleStatus {
    pub name: String,
    pub enabled: bool,
    pub state: ModuleState,
    pub device: String,
    pub vram_used_mb: u64,
    pub vram_budget_mb: u64,
    pub detail: String,
    pub last_error: String,
    pub local_only: bool,
}
