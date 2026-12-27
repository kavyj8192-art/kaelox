import React from "react";
import { Cpu, Layers, Link2, Shield, Box } from "lucide-react";
import type { HealthStatus, SwarmResponse } from "../types";

interface Props {
  health: HealthStatus | null;
  coreOnline: boolean;
  lastSwarm: SwarmResponse | null;
  processing: boolean;
}

const SPECIALISTS = [
  { role: "planner", label: "Planner" },
  { role: "coder", label: "Coder" },
  { role: "security_auditor", label: "Security" },
  { role: "memory_curator", label: "Memory" },
  { role: "comm_manager", label: "Comms" },
  { role: "research_analyst", label: "Research" },
];

export const DaemonStatusList: React.FC<Props> = ({ health, coreOnline, lastSwarm, processing }) => {
  const pyOnline = health?.subsystems?.python_agents?.startsWith("online") ?? false;
  const daemons = [
    {
      name: "Rust Core",
      detail: coreOnline ? ":7420 · Tokio" : ":7420 · fallback",
      online: coreOnline,
      icon: <Cpu className="w-3.5 h-3.5" />,
    },
    {
      name: "Python Swarm",
      detail: pyOnline ? ":7421 · 6 agents" : ":7421 · standby",
      online: pyOnline,
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      name: "gRPC / IPC",
      detail: coreOnline ? "kaelox.sock · :50051" : "standby",
      online: coreOnline,
      icon: <Link2 className="w-3.5 h-3.5" />,
    },
    {
      name: "Wasmtime",
      detail: health?.subsystems?.sandbox ?? "fuel-metered",
      online: true,
      icon: <Box className="w-3.5 h-3.5" />,
    },
    {
      name: "Vault / Guard",
      detail: `AES-256-GCM · ${health?.subsystems?.vault ?? "locked"}`,
      online: true,
      icon: <Shield className="w-3.5 h-3.5" />,
    },
  ];

  const activeRoles = new Set((lastSwarm?.graph_nodes ?? []).map((n) => n.agent_role));

  return (
    <div className="hud-panel p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
          Daemons &amp; Bridge
        </h3>
        <span className="text-[9px] font-mono text-[#00D4FF]/80 uppercase tracking-wider">
          {coreOnline ? "LIVE" : "PREVIEW"}
        </span>
      </div>

      <div className="space-y-1.5">
        {daemons.map((d) => (
          <div
            key={d.name}
            className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#070B14]/65 border border-[#00D4FF]/12 text-[11px] font-mono"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={d.online ? "text-[#00D4FF]" : "text-[#4D668A]"}>{d.icon}</span>
              <div className="min-w-0">
                <div className="text-[#E6F1FF] leading-tight truncate">{d.name}</div>
                <div className="text-[9px] text-[#4D668A] truncate">{d.detail}</div>
              </div>
            </div>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                d.online
                  ? "bg-[#00D4FF] shadow-[0_0_8px_#00D4FF]"
                  : "bg-[#4D668A]/50"
              }`}
            />
          </div>
        ))}
      </div>

      {/* Compact Active Agents Matrix */}
      <div className="pt-2 border-t border-[#00D4FF]/12 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono text-[#8CA4C4] uppercase tracking-wider">
          <span>Active Agents</span>
          <span>{processing ? "RUNNING" : "READY"}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {SPECIALISTS.map((sp) => {
            const lit = processing || activeRoles.has(sp.role);
            return (
              <div
                key={sp.role}
                className={`px-2 py-1 rounded border text-[10px] font-mono flex items-center justify-between transition-all ${
                  lit
                    ? "border-[#00D4FF]/45 bg-[#00D4FF]/10 text-[#E6F1FF]"
                    : "border-[#00D4FF]/12 bg-[#070B14]/50 text-[#4D668A]"
                }`}
              >
                <span>{sp.label}</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    processing
                      ? "bg-[#00D4FF] animate-pulse-slow"
                      : lit
                        ? "bg-[#00D4FF]"
                        : "bg-[#4D668A]/40"
                  }`}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
