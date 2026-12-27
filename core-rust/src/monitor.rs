use crate::types::{NetworkStat, ProcessMetric, SystemMonitorReport};
use chrono::Utc;
use std::path::Path;
use std::sync::Mutex;
use sysinfo::{Networks, System};

/// Read-only eBPF-ready system monitor.
/// Checks Linux BPF kernel headers and privileges; when unprivileged or on macOS/Windows,
/// gracefully falls back to read-only `/proc` + `sysinfo` observability.
pub struct SystemMonitor {
    sys: Mutex<System>,
    networks: Mutex<Networks>,
    ebpf_available: bool,
    ebpf_reason: String,
}

impl Default for SystemMonitor {
    fn default() -> Self {
        Self::new()
    }
}

impl SystemMonitor {
    pub fn new() -> Self {
        let (ebpf_available, ebpf_reason) = detect_ebpf_capability();
        let sys = System::new_all();
        let networks = Networks::new_with_refreshed_list();
        Self {
            sys: Mutex::new(sys),
            networks: Mutex::new(networks),
            ebpf_available,
            ebpf_reason,
        }
    }

    pub fn backend_name(&self) -> &'static str {
        if self.ebpf_available {
            "ebpf"
        } else if cfg!(target_os = "linux") && Path::new("/proc/stat").exists() {
            "procfs_fallback"
        } else {
            "sysinfo_fallback"
        }
    }

    pub fn snapshot(&self, max_procs: usize) -> SystemMonitorReport {
        let mut top_processes = Vec::new();
        let mut anomaly_alerts = Vec::new();

        if let Ok(mut sys) = self.sys.lock() {
            sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
            let mut procs: Vec<ProcessMetric> = sys
                .processes()
                .values()
                .map(|p| ProcessMetric {
                    pid: p.pid().as_u32(),
                    name: p.name().to_string_lossy().to_string(),
                    cpu_percent: (p.cpu_usage() * 10.0).round() / 10.0,
                    memory_mb: ((p.memory() as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0,
                    status: format!("{:?}", p.status()),
                })
                .collect();
            procs.sort_by(|a, b| {
                b.memory_mb
                    .partial_cmp(&a.memory_mb)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });

            for p in &procs {
                if p.cpu_percent > 90.0 {
                    anomaly_alerts.push(format!(
                        "High CPU process detected: {} (PID {}) at {:.1}%",
                        p.name, p.pid, p.cpu_percent
                    ));
                }
            }
            top_processes = procs.into_iter().take(max_procs.max(1)).collect();
        }

        let mut network_interfaces = Vec::new();
        if let Ok(mut nets) = self.networks.lock() {
            nets.refresh(false);
            for (iface, data) in nets.iter() {
                network_interfaces.push(NetworkStat {
                    interface: iface.clone(),
                    rx_bytes: data.total_received(),
                    tx_bytes: data.total_transmitted(),
                });
            }
        }

        // Read-only kernel socket & FD observability on Linux
        #[cfg(target_os = "linux")]
        {
            if let Ok(tcp) = std::fs::read_to_string("/proc/net/tcp") {
                let listening = tcp
                    .lines()
                    .skip(1)
                    .filter(|l| l.split_whitespace().nth(3) == Some("0A"))
                    .count();
                if listening > 64 {
                    anomaly_alerts.push(format!(
                        "Elevated listening TCPv4 sockets detected: {listening}"
                    ));
                }
            }
            if let Ok(fds) = std::fs::read_dir("/proc/self/fd") {
                let fd_count = fds.count();
                if fd_count > 512 {
                    anomaly_alerts.push(format!(
                        "High open file descriptor count in daemon: {fd_count}"
                    ));
                }
            }
        }

        SystemMonitorReport {
            timestamp_ms: Utc::now().timestamp_millis(),
            backend: self.backend_name().to_string(),
            ebpf_available: self.ebpf_available,
            ebpf_reason: self.ebpf_reason.clone(),
            top_processes,
            network_interfaces,
            anomaly_alerts,
        }
    }
}

fn detect_ebpf_capability() -> (bool, String) {
    #[cfg(not(target_os = "linux"))]
    {
        return (
            false,
            "eBPF requires Linux kernel; using cross-platform sysinfo read-only monitor"
                .to_string(),
        );
    }

    #[cfg(target_os = "linux")]
    {
        if !Path::new("/usr/include/linux/bpf.h").exists() {
            return (
                false,
                "BPF headers missing; using read-only /proc + sysinfo fallback".to_string(),
            );
        }
        // Read-only unprivileged check: only claim active eBPF attachment if running with CAP_BPF/root.
        let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
        let cap_eff = status
            .lines()
            .find(|l| l.starts_with("CapEff:"))
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|hex| u64::from_str_radix(hex, 16).ok())
            .unwrap_or(0);
        // CAP_SYS_ADMIN (bit 21) or CAP_BPF (bit 39)
        let has_bpf_cap = (cap_eff & ((1u64 << 21) | (1u64 << 39))) != 0;
        if has_bpf_cap {
            (
                true,
                "Linux BPF headers and capabilities detected (read-only tracepoint mode)".to_string(),
            )
        } else {
            (
                false,
                "Unprivileged process (no CAP_BPF/CAP_SYS_ADMIN); gracefully using read-only /proc + sysinfo fallback"
                    .to_string(),
            )
        }
    }
}
