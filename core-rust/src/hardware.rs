use crate::types::{ScalingProfile, TelemetrySnapshot};
use chrono::Utc;
use std::process::Command;
use std::sync::Mutex;
use sysinfo::{Components, System};

/// Hardware-Aware Dynamic Scaler.
/// Samples CPU, RAM, load average, thermals, and optional NVIDIA GPU/VRAM (via nvidia-smi),
/// then computes an optimal LLM context window, quantization, GPU layer offload, and swarm concurrency.
pub struct HardwareScaler {
    sys: Mutex<System>,
    components: Mutex<Components>,
    cached_gpu: Mutex<Option<GpuInfo>>,
}

#[derive(Debug, Clone)]
struct GpuInfo {
    name: String,
    util_percent: f32,
    vram_used_mb: u64,
    vram_total_mb: u64,
    temp_celsius: f32,
}

impl Default for HardwareScaler {
    fn default() -> Self {
        Self::new()
    }
}

impl HardwareScaler {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        let components = Components::new_with_refreshed_list();
        Self {
            sys: Mutex::new(sys),
            components: Mutex::new(components),
            cached_gpu: Mutex::new(None),
        }
    }

    pub fn sample(&self, monitor_backend: &str) -> TelemetrySnapshot {
        let (cpu_percent, cpu_cores, ram_used_mb, ram_total_mb, process_count) = {
            if let Ok(mut sys) = self.sys.lock() {
                sys.refresh_cpu_usage();
                sys.refresh_memory();
                sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
                let cpu = sys.global_cpu_usage();
                let cores = sys.cpus().len().max(1) as u32;
                let ram_used = sys.used_memory() / (1024 * 1024);
                let ram_total = (sys.total_memory() / (1024 * 1024)).max(1);
                let procs = sys.processes().len();
                (cpu, cores, ram_used, ram_total, procs)
            } else {
                (0.0, 1, 0, 1024, 0)
            }
        };

        let mut thermal = 42.0_f32;
        if let Ok(mut comps) = self.components.lock() {
            comps.refresh(false);
            let temps: Vec<f32> = comps
                .iter()
                .filter_map(|c| c.temperature())
                .filter(|t| *t > 0.0 && *t < 150.0)
                .collect();
            if let Some(max_t) = temps.into_iter().reduce(f32::max) {
                thermal = max_t;
            }
        }

        let gpu = probe_nvidia_gpu().or_else(|| self.cached_gpu.lock().ok().and_then(|g| g.clone()));
        if let Some(ref info) = gpu {
            if let Ok(mut g) = self.cached_gpu.lock() {
                *g = Some(info.clone());
            }
            if info.temp_celsius > thermal {
                thermal = info.temp_celsius;
            }
        }

        let load_avg_1m = System::load_average().one;
        let (gpu_available, gpu_name, gpu_util_percent, vram_used_mb, vram_total_mb) = match gpu {
            Some(g) => (true, g.name, g.util_percent, g.vram_used_mb, g.vram_total_mb),
            None => (
                false,
                "CPU-Only (no NVIDIA GPU detected)".to_string(),
                0.0,
                0,
                0,
            ),
        };

        let free_ram_mb = ram_total_mb.saturating_sub(ram_used_mb);
        let free_vram_mb = vram_total_mb.saturating_sub(vram_used_mb);
        let scaling = compute_scaling_profile(
            cpu_percent,
            free_ram_mb,
            gpu_available,
            free_vram_mb,
            thermal,
        );

        TelemetrySnapshot {
            timestamp_ms: Utc::now().timestamp_millis(),
            cpu_percent: (cpu_percent * 10.0).round() / 10.0,
            cpu_cores,
            ram_used_mb,
            ram_total_mb,
            gpu_available,
            gpu_name,
            gpu_util_percent,
            vram_used_mb,
            vram_total_mb,
            thermal_celsius: (thermal * 10.0).round() / 10.0,
            monitor_backend: monitor_backend.to_string(),
            process_count,
            load_avg_1m: (load_avg_1m * 100.0).round() / 100.0,
            scaling,
        }
    }
}

/// Pure deterministic scaling policy so unit tests can verify every hardware envelope.
pub fn compute_scaling_profile(
    cpu_percent: f32,
    free_ram_mb: u64,
    gpu_available: bool,
    free_vram_mb: u64,
    thermal_celsius: f32,
) -> ScalingProfile {
    if thermal_celsius >= 85.0 {
        return ScalingProfile {
            tier: "thermal_throttle".to_string(),
            context_window: 2048,
            quantization: "Q3_K_S".to_string(),
            gpu_layers: if gpu_available { 12 } else { 0 },
            max_parallel_agents: 1,
            recommended_model: "qwen2.5:3b-instruct-q3_K_S".to_string(),
            rationale: format!(
                "Thermal ceiling hit ({thermal_celsius:.1}°C >= 85°C); throttled context & concurrency."
            ),
        };
    }

    if gpu_available && free_vram_mb >= 10_500 && cpu_percent < 80.0 {
        return ScalingProfile {
            tier: "performance".to_string(),
            context_window: 16_384,
            quantization: "Q8_0".to_string(),
            gpu_layers: 99,
            max_parallel_agents: 6,
            recommended_model: "qwen2.5:14b-instruct-q8_0".to_string(),
            rationale: format!(
                "{free_vram_mb} MiB VRAM free (12 GB+ RTX 4070 Ti class) with cool thermals ({thermal_celsius:.1}°C); full GPU offload enabled."
            ),
        };
    }

    if gpu_available && free_vram_mb >= 5_500 {
        return ScalingProfile {
            tier: "balanced".to_string(),
            context_window: 8_192,
            quantization: "Q5_K_M".to_string(),
            gpu_layers: 32,
            max_parallel_agents: 4,
            recommended_model: "qwen2.5:7b-instruct-q5_K_M".to_string(),
            rationale: format!(
                "{free_vram_mb} MiB VRAM free; partial/full offload with Q5_K_M."
            ),
        };
    }

    if free_ram_mb >= 8_000 && cpu_percent < 75.0 {
        return ScalingProfile {
            tier: "balanced".to_string(),
            context_window: 8_192,
            quantization: "Q4_K_M".to_string(),
            gpu_layers: 0,
            max_parallel_agents: 3,
            recommended_model: "qwen2.5:7b-instruct-q4_K_M".to_string(),
            rationale: format!(
                "CPU-only mode with {free_ram_mb} MiB free RAM; Q4_K_M balances speed & recall."
            ),
        };
    }

    ScalingProfile {
        tier: "eco".to_string(),
        context_window: 4_096,
        quantization: "Q4_K_M".to_string(),
        gpu_layers: 0,
        max_parallel_agents: 2,
        recommended_model: "qwen2.5:3b-instruct-q4_K_M".to_string(),
        rationale: format!(
            "Constrained envelope (CPU {cpu_percent:.1}%, free RAM {free_ram_mb} MiB); eco profile active."
        ),
    }
}

fn probe_nvidia_gpu() -> Option<GpuInfo> {
    let output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()?
        .trim()
        .to_string();
    let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
    if parts.len() < 5 {
        return None;
    }
    Some(GpuInfo {
        name: parts[0].to_string(),
        util_percent: parts[1].parse().unwrap_or(0.0),
        vram_used_mb: parts[2].parse().unwrap_or(0),
        vram_total_mb: parts[3].parse().unwrap_or(0),
        temp_celsius: parts[4].parse().unwrap_or(0.0),
    })
}
