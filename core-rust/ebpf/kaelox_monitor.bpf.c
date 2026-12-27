/* Read-only eBPF CO-RE observability program for Kaelox Linux Monitor.
 *
 * Strictly read-only: records process exec timestamps and outbound TCP connect
 * counters into a BPF perf/ring buffer for defensive anomaly detection.
 * Does NOT block, redirect, intercept, or modify kernel/process behavior.
 */

#include <linux/bpf.h>
#include <linux/ptrace.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_core_read.h>

char LICENSE[] SEC("license") = "Dual BSD/GPL";

struct kaelox_exec_event {
    __u32 pid;
    __u32 uid;
    __u64 ts_ns;
    char comm[16];
};

struct {
    __uint(type, BPF_MAP_TYPE_RINGBUF);
    __uint(max_entries, 256 * 1024);
} kaelox_events SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_ARRAY);
    __uint(max_entries, 2);
    __type(key, __u32);
    __type(value, __u64);
} kaelox_counters SEC(".maps");

/* Index 0 = exec count, Index 1 = tcp state transition count */
static __always_inline void inc_counter(__u32 idx) {
    __u64 *val = bpf_map_lookup_elem(&kaelox_counters, &idx);
    if (val) {
        __sync_fetch_and_add(val, 1);
    }
}

SEC("tracepoint/sched/sched_process_exec")
int handle_sched_process_exec(void *ctx) {
    inc_counter(0);
    struct kaelox_exec_event *ev = bpf_ringbuf_reserve(&kaelox_events, sizeof(*ev), 0);
    if (!ev) {
        return 0;
    }
    __u64 pid_tgid = bpf_get_current_pid_tgid();
    ev->pid = pid_tgid >> 32;
    ev->uid = bpf_get_current_uid_gid() & 0xFFFFFFFF;
    ev->ts_ns = bpf_ktime_get_ns();
    bpf_get_current_comm(&ev->comm, sizeof(ev->comm));
    bpf_ringbuf_submit(ev, 0);
    return 0;
}

SEC("tracepoint/sock/inet_sock_set_state")
int handle_inet_sock_state(void *ctx) {
    inc_counter(1);
    return 0;
}
