import React, { useEffect, useState } from "react";
import { Shield, Bell, Share2, Activity, Check, X, Lock } from "lucide-react";
import { kaeloxApi } from "../api";
import type { AuditReport, NotificationItem, P2pStatus, SystemMonitorReport } from "../types";

export const SecurityPanel: React.FC = () => {
  const [audit, setAudit] = useState<AuditReport | null>(null);
  const [monitor, setMonitor] = useState<SystemMonitorReport | null>(null);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [p2p, setP2p] = useState<P2pStatus | null>(null);
  const [readerBackend, setReaderBackend] = useState<string>("manual_queue_fallback");

  const [msgSender, setMsgSender] = useState("Alex");
  const [msgBody, setMsgBody] = useState("");
  const [peerName, setPeerName] = useState("");
  const [peerAddr, setPeerAddr] = useState("192.168.1.42:7420");
  const [p2pOut, setP2pOut] = useState<string | null>(null);

  const loadAll = async () => {
    const [m, n, p, r] = await Promise.all([
      kaeloxApi.monitor().catch(() => null),
      kaeloxApi.notifications().catch(() => ({ notifications: [] })),
      kaeloxApi.p2pStatus().catch(() => null),
      kaeloxApi.notificationsReaderStatus().catch(() => null),
    ]);
    if (m) setMonitor(m);
    setNotifs(n.notifications);
    if (p) setP2p(p);
    if (r) setReaderBackend(r.backend);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const toggleP2p = async () => {
    const next = !(p2p?.enabled ?? false);
    const updated = await kaeloxApi.p2pToggle(next);
    setP2p(updated);
  };

  const runAudit = async () => {
    setAudit(await kaeloxApi.runAudit());
  };

  const decide = async (id: string, approve: boolean) => {
    await kaeloxApi.decideNotification(id, approve);
    loadAll();
  };

  const testSummarize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgBody.trim()) return;
    await kaeloxApi.summarizeNotification("Desktop Bridge", msgSender, msgBody.trim());
    setMsgBody("");
    loadAll();
  };

  const addPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!peerName.trim()) return;
    await kaeloxApi.registerPeer(peerName.trim(), peerAddr.trim(), "wireguard_lan");
    setPeerName("");
    loadAll();
  };

  const testEnvelope = async () => {
    const env = await kaeloxApi.p2pEncrypt({ kind: "memory_delta", count: 3, cloud: false });
    const rec = await kaeloxApi.p2pReceive(env as unknown as Record<string, unknown>);
    setP2pOut(`AES-256-GCM envelope verified=${rec.verified} · digest=${env.digest_hex.slice(0, 16)}`);
    loadAll();
  };

  const showWireguard = async () => {
    const wg = await kaeloxApi.p2pWireguard();
    setP2pOut(wg.config);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* Defensive Security Auditor */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#5CE1FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Defensive Security Auditor (Local Scope)
            </h3>
          </div>
          <button
            onClick={runAudit}
            className="px-3 py-1 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-[11px] font-mono hover:bg-[#00D4FF]/30"
          >
            RUN AUDIT
          </button>
        </div>

        {audit ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-3 font-mono">
              <div>
                <div className="text-[10px] text-[#4D668A]">HARDENING SCORE</div>
                <div className="text-2xl font-bold text-[#5CE1FF]">{audit.score}/100</div>
              </div>
              <div className="text-right text-[10px] text-[#8CA4C4]">
                <div>{audit.checks_run} checks run</div>
                <div>{audit.findings.length} finding(s)</div>
              </div>
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto hud-scrollbar">
              {audit.findings.map((f, i) => (
                <div key={i} className="bg-[#070B14]/70 border border-[#00D4FF]/20 rounded-lg p-2 text-[11px] font-mono">
                  <span className="text-[#00D4FF] uppercase mr-2">[{f.severity}]</span>
                  <span className="text-[#E6F1FF]">{f.summary}</span>
                  <p className="text-[10px] text-[#4D668A] mt-0.5">Fix: {f.remediation}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs font-mono text-[#4D668A]">
            Recursively checks local vault permissions, secret patterns, lockfile hygiene, and loopback bindings.
          </p>
        )}
      </div>

      {/* Confirmation-Gated Notifications */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#00D4FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Authorized Notification &amp; Reply Gate
            </h3>
          </div>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded border border-[#00D4FF]/25 text-[#8CA4C4]">
            {readerBackend}
          </span>
        </div>
        <form onSubmit={testSummarize} className="flex gap-2">
          <input
            value={msgSender}
            onChange={(e) => setMsgSender(e.target.value)}
            className="w-20 bg-[#070B14] border border-[#00D4FF]/20 rounded px-2 py-1 text-[11px] font-mono"
            placeholder="Sender"
          />
          <input
            value={msgBody}
            onChange={(e) => setMsgBody(e.target.value)}
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded px-2.5 py-1 text-[11px] font-mono"
            placeholder="Incoming message to scan, summarize & draft..."
          />
          <button className="px-2.5 py-1 rounded border border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#7CE8FF] text-[10px] font-mono">
            DRAFT
          </button>
        </form>
        <div className="space-y-2 max-h-48 overflow-y-auto hud-scrollbar">
          {notifs.map((n) => (
            <div key={n.id} className="bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-2.5 text-xs font-mono space-y-1.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-[#00D4FF]">{n.source_app} · {n.sender}</span>
                <span className="text-[#4D668A] uppercase">{n.status}</span>
              </div>
              <p className="text-[#E6F1FF] text-[11px]">{n.summary}</p>
              {n.drafted_reply && (
                <p className="text-[10px] text-[#7CE8FF] bg-[#0A84FF]/10 border border-[#0A84FF]/30 rounded px-2 py-1">
                  Draft: {n.drafted_reply}
                </p>
              )}
              {n.status === "pending_review" && (
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => decide(n.id, true)}
                    className="px-2 py-0.5 rounded border border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#5CE1FF] text-[10px] flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" /> {n.drafted_reply ? "Approve & Send" : "Ack"}
                  </button>
                  <button
                    onClick={() => decide(n.id, false)}
                    className="px-2 py-0.5 rounded border border-[#00D4FF]/20 text-[#8CA4C4] text-[10px] flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> Dismiss
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* eBPF / Read-Only System Monitor */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#00D4FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Kernel / System Monitor ({monitor?.backend ?? "..."})
            </h3>
          </div>
          <span className="text-[10px] font-mono text-[#8CA4C4]">
            eBPF: {monitor?.ebpf_available ? "active" : "fallback"}
          </span>
        </div>
        <p className="text-[10px] font-mono text-[#4D668A]">{monitor?.ebpf_reason}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] font-mono text-left">
            <thead className="text-[#4D668A] border-b border-[#00D4FF]/20">
              <tr>
                <th className="py-1">PID</th>
                <th>PROCESS</th>
                <th className="text-right">CPU</th>
                <th className="text-right">MEM</th>
              </tr>
            </thead>
            <tbody>
              {(monitor?.top_processes ?? []).slice(0, 6).map((p) => (
                <tr key={p.pid} className="border-b border-[#00D4FF]/20/30 text-[#C5D8F0]">
                  <td className="py-1 text-[#4D668A]">{p.pid}</td>
                  <td className="truncate max-w-[160px]">{p.name}</td>
                  <td className="text-right text-[#00D4FF]">{p.cpu_percent.toFixed(1)}%</td>
                  <td className="text-right text-[#5CE1FF]">{p.memory_mb.toFixed(0)} MB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Encrypted P2P LAN Sync */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#5BA8FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Encrypted LAN P2P Node Sync
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-[#5CE1FF]">AES-256-GCM · NO CLOUD</span>
            <button
              type="button"
              onClick={toggleP2p}
              className={`px-2 py-0.5 rounded border text-[9px] font-mono ${
                p2p?.enabled
                  ? "border-[#00D4FF]/65 bg-[#00D4FF]/18 text-[#E6F1FF]"
                  : "border-[#00D4FF]/20 text-[#4D668A] hover:text-[#8CA4C4]"
              }`}
            >
              {p2p?.enabled ? "SYNC ON" : "SYNC OFF"}
            </button>
          </div>
        </div>
        <div className="bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-2.5 font-mono text-[11px] space-y-1">
          <div className="text-[#8CA4C4]">Peer ID: <span className="text-[#00D4FF]">{p2p?.local_peer_id ?? "—"}</span></div>
          <div className="text-[#8CA4C4]">Paired: <span className="text-[#5CE1FF]">{p2p?.peer_count ?? 0}</span> · mDNS: <span className="text-[#7CE8FF]">_kaelox._tcp.local</span> · Transports: {p2p?.transports.join(", ") ?? "mdns, wireguard"}</div>
        </div>
        <form onSubmit={addPeer} className="flex gap-2">
          <input
            value={peerName}
            onChange={(e) => setPeerName(e.target.value)}
            placeholder="Peer name (e.g., laptop)"
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded px-2.5 py-1 text-[11px] font-mono"
          />
          <input
            value={peerAddr}
            onChange={(e) => setPeerAddr(e.target.value)}
            className="w-36 bg-[#070B14] border border-[#00D4FF]/20 rounded px-2.5 py-1 text-[11px] font-mono"
          />
          <button className="px-2.5 py-1 rounded border border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#8CC4FF] text-[10px] font-mono">
            PAIR
          </button>
        </form>
        <div className="flex gap-2">
          <button
            onClick={testEnvelope}
            className="px-2.5 py-1 rounded border border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#7CE8FF] text-[10px] font-mono flex items-center gap-1"
          >
            <Lock className="w-3 h-3" /> TEST ENVELOPE
          </button>
          <button
            onClick={showWireguard}
            className="px-2.5 py-1 rounded border border-[#00D4FF]/20 text-[#C5D8F0] text-[10px] font-mono"
          >
            WIREGUARD CONFIG
          </button>
        </div>
        {p2pOut && (
          <pre className="bg-[#070B14] border border-[#00D4FF]/20 rounded p-2 text-[10px] font-mono text-[#7CE8FF] whitespace-pre-wrap max-h-28 overflow-auto hud-scrollbar">
            {p2pOut}
          </pre>
        )}
      </div>
    </div>
  );
};
