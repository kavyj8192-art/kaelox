# Kaelox Read-Only eBPF Monitor

This directory contains `kaelox_monitor.bpf.c`, a strictly read-only CO-RE tracepoint program targeting:
- `tracepoint/sched/sched_process_exec` — process spawn count & command name ring buffer
- `tracepoint/sock/inet_sock_set_state` — TCP state transition counter

## Build & Load (Linux with `CAP_BPF` + `CAP_PERFMON` or root)
```bash
sudo apt-get install -y clang llvm libbpf-dev linux-headers-$(uname -r)
make -C core-rust/ebpf
```

When `kaelox-core` runs unprivileged or on macOS/Windows, `src/monitor.rs` automatically falls back to read-only `/proc` + `sysinfo` observability without failing.
