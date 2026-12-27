use crate::event_bus::EventBus;
use crate::hardware::HardwareScaler;
use crate::monitor::SystemMonitor;
use crate::types::EventSeverity;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::Path;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};
use tracing::{info, warn};

/// Length-prefixed zero-copy-friendly IPC frame header for local Unix Domain Socket transport.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpcEnvelope {
    pub channel: String,
    pub correlation_id: String,
    pub payload: serde_json::Value,
}

pub fn encode_frame(env: &IpcEnvelope) -> anyhow::Result<Vec<u8>> {
    let body = serde_json::to_vec(env)?;
    let len = (body.len() as u32).to_be_bytes();
    let mut out = Vec::with_capacity(4 + body.len());
    out.extend_from_slice(&len);
    out.extend_from_slice(&body);
    Ok(out)
}

pub fn decode_frame(buf: &[u8]) -> anyhow::Result<Option<(IpcEnvelope, usize)>> {
    if buf.len() < 4 {
        return Ok(None);
    }
    let len = u32::from_be_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
    if len > 8 * 1024 * 1024 {
        anyhow::bail!("IPC frame exceeds 8 MiB safety limit");
    }
    if buf.len() < 4 + len {
        return Ok(None);
    }
    let env: IpcEnvelope = serde_json::from_slice(&buf[4..4 + len])?;
    Ok(Some((env, 4 + len)))
}

/// Spawns the live Unix Domain Socket IPC server for low-latency Rust <-> Python communication.
pub async fn run_uds_server(
    socket_path: &Path,
    event_bus: EventBus,
    hardware: Arc<HardwareScaler>,
    monitor: Arc<SystemMonitor>,
) -> anyhow::Result<()> {
    if let Some(parent) = socket_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if socket_path.exists() {
        let _ = std::fs::remove_file(socket_path);
    }

    let listener = UnixListener::bind(socket_path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(socket_path, std::fs::Permissions::from_mode(0o600));
    }
    info!(socket = %socket_path.display(), "Kaelox Unix Domain Socket IPC listener active");

    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                let bus = event_bus.clone();
                let hw = Arc::clone(&hardware);
                let mon = Arc::clone(&monitor);
                tokio::spawn(async move {
                    if let Err(e) = handle_ipc_client(stream, bus, hw, mon).await {
                        warn!(error = %e, "IPC client session ended with error");
                    }
                });
            }
            Err(e) => {
                warn!(error = %e, "IPC accept error");
                break;
            }
        }
    }
    Ok(())
}

async fn handle_ipc_client(
    mut stream: UnixStream,
    event_bus: EventBus,
    hardware: Arc<HardwareScaler>,
    monitor: Arc<SystemMonitor>,
) -> anyhow::Result<()> {
    let mut len_buf = [0u8; 4];
    loop {
        match stream.read_exact(&mut len_buf).await {
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(e) => return Err(e.into()),
        }
        let len = u32::from_be_bytes(len_buf) as usize;
        if len > 8 * 1024 * 1024 {
            anyhow::bail!("IPC frame too large: {len}");
        }
        let mut body = vec![0u8; len];
        stream.read_exact(&mut body).await?;
        let env: IpcEnvelope = serde_json::from_slice(&body)?;

        let reply_payload = match env.channel.as_str() {
            "ping" => json!({ "pong": true, "transport": "unix_domain_socket" }),
            "telemetry" => serde_json::to_value(hardware.sample(monitor.backend_name()))?,
            "recent_events" => json!({ "events": event_bus.recent(20) }),
            "event_publish" => {
                let topic = env
                    .payload
                    .get("topic")
                    .and_then(|v| v.as_str())
                    .unwrap_or("ipc.event");
                let source = env
                    .payload
                    .get("source")
                    .and_then(|v| v.as_str())
                    .unwrap_or("python-ipc");
                event_bus.emit(topic, source, EventSeverity::Info, env.payload.clone());
                json!({ "accepted": true, "topic": topic })
            }
            other => json!({ "error": format!("unknown IPC channel: {other}") }),
        };

        let reply = IpcEnvelope {
            channel: format!("{}.reply", env.channel),
            correlation_id: env.correlation_id,
            payload: reply_payload,
        };
        let encoded = encode_frame(&reply)?;
        stream.write_all(&encoded).await?;
        stream.flush().await?;
    }
}
