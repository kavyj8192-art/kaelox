use std::env;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct CoreConfig {
    pub host: String,
    pub port: u16,
    pub python_agent_url: String,
    pub data_dir: PathBuf,
    pub workspace_dir: PathBuf,
    pub ipc_socket_path: PathBuf,
    pub vault_file: PathBuf,
    pub wasm_plugins_dir: PathBuf,
    pub p2p_enabled: bool,
    pub telemetry_interval_ms: u64,
}

impl CoreConfig {
    pub fn from_env() -> Self {
        let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let root_guess = if cwd.join("core-rust").exists() {
            cwd.clone()
        } else if cwd.file_name().and_then(|n| n.to_str()) == Some("core-rust") {
            cwd.parent().map(|p| p.to_path_buf()).unwrap_or(cwd.clone())
        } else {
            cwd.clone()
        };

        let data_dir = env::var("KAELOX_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_guess.join(".kaelox-data"));
        let workspace_dir = env::var("KAELOX_WORKSPACE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_guess.clone());
        let vault_file = data_dir.join("vault.enc.json");
        let ipc_socket_path = env::var("KAELOX_IPC_SOCKET")
            .map(PathBuf::from)
            .unwrap_or_else(|_| data_dir.join("kaelox.sock"));
        let wasm_plugins_dir = env::var("KAELOX_WASM_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_guess.join("wasm-plugins").join("plugins"));

        let p2p_from_file = std::env::var("KAELOX_MODULES_CONFIG")
            .map(PathBuf::from)
            .unwrap_or_else(|_| root_guess.join("config").join("modules.json"));
        let file_p2p_enabled = std::fs::read_to_string(&p2p_from_file)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.pointer("/modules/p2p_sync/enabled").and_then(|b| b.as_bool()))
            .unwrap_or(false);

        Self {
            host: env::var("KAELOX_HOST").unwrap_or_else(|_| "127.0.0.1".to_string()),
            port: env::var("KAELOX_PORT")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(7420),
            python_agent_url: env::var("KAELOX_AGENT_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:7421".to_string()),
            data_dir,
            workspace_dir,
            ipc_socket_path,
            vault_file,
            wasm_plugins_dir,
            p2p_enabled: env::var("KAELOX_P2P_ENABLED")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(file_p2p_enabled),
            telemetry_interval_ms: env::var("KAELOX_TELEMETRY_MS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(1500),
        }
    }
}
