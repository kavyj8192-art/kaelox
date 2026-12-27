use kaelox_core::api::{build_router, AppState};
use kaelox_core::config::CoreConfig;
use std::net::SocketAddr;
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("kaelox_core=info,tower_http=info")),
        )
        .with_target(false)
        .compact()
        .init();

    let cfg = CoreConfig::from_env();
    std::fs::create_dir_all(&cfg.data_dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&cfg.data_dir, std::fs::Permissions::from_mode(0o700));
    }

    let addr: SocketAddr = format!("{}:{}", cfg.host, cfg.port).parse()?;
    let state = AppState::build(cfg.clone())?;

    // Start live Unix Domain Socket IPC listener for zero-copy-friendly local Rust <-> Python messaging.
    {
        let sock_path = cfg.ipc_socket_path.clone();
        let bus = state.event_bus.clone();
        let hw = std::sync::Arc::clone(&state.hardware);
        let mon = std::sync::Arc::clone(&state.monitor);
        tokio::spawn(async move {
            if let Err(e) = kaelox_core::ipc::run_uds_server(&sock_path, bus, hw, mon).await {
                warn!(error = %e, "UDS IPC listener stopped");
            }
        });
    }

    info!(
        host = %cfg.host,
        port = cfg.port,
        ipc_socket = %cfg.ipc_socket_path.display(),
        monitor = state.monitor.backend_name(),
        agent_url = %cfg.python_agent_url,
        peer_id = %state.p2p.local_peer_id(),
        "Starting Kaelox Rust Core Daemon"
    );

    if cfg.host == "0.0.0.0" {
        warn!("Binding to 0.0.0.0 exposes local API beyond loopback; prefer 127.0.0.1.");
    }

    let app = build_router(state);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    info!("Kaelox Rust Core Daemon shut down cleanly.");
    Ok(())
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    info!("Shutdown signal received.");
}
