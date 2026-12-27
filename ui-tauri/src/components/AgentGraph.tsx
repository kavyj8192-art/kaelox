import React from "react";
import { Network } from "lucide-react";
import type { AgentNode } from "../types";

interface Props {
  nodes: AgentNode[];
}

const DEFAULT_NODES: AgentNode[] = [
  { id: "d1", task_id: "t1", agent_role: "memory_curator", description: "Vector Memory & KG", depends_on: [], status: "completed", attempt: 1, idempotent: true, permission_tier: "allowed", output_summary: "Ready", fallback_strategy: "", latency_ms: 0 },
  { id: "d2", task_id: "t2", agent_role: "planner", description: "HuggingGPT DAG Planner", depends_on: ["t1"], status: "completed", attempt: 1, idempotent: true, permission_tier: "allowed", output_summary: "Ready", fallback_strategy: "", latency_ms: 0 },
  { id: "d3", task_id: "t3", agent_role: "coder", description: "Code & WASM", depends_on: ["t2"], status: "pending", attempt: 1, idempotent: true, permission_tier: "confirm_required", output_summary: "Standby", fallback_strategy: "", latency_ms: 0 },
  { id: "d4", task_id: "t4", agent_role: "security_auditor", description: "Defensive Audit", depends_on: ["t2"], status: "pending", attempt: 1, idempotent: true, permission_tier: "allowed", output_summary: "Standby", fallback_strategy: "", latency_ms: 0 },
  { id: "d5", task_id: "t6", agent_role: "research_analyst", description: "Council Synthesis", depends_on: ["t3", "t4"], status: "pending", attempt: 1, idempotent: true, permission_tier: "allowed", output_summary: "Standby", fallback_strategy: "", latency_ms: 0 },
];

const STATUS_STYLE: Record<string, { stroke: string; fill: string; text: string }> = {
  completed: { stroke: "#00D4FF", fill: "rgba(0,212,255,0.12)", text: "#E6F1FF" },
  healed: { stroke: "#5CE1FF", fill: "rgba(10,132,255,0.22)", text: "#7CE8FF" },
  running: { stroke: "#00D4FF", fill: "rgba(0,212,255,0.22)", text: "#E6F1FF" },
  failed: { stroke: "#FF4D6D", fill: "rgba(255,77,109,0.16)", text: "#FF8FA3" },
  pending: { stroke: "rgba(0,212,255,0.2)", fill: "rgba(7,11,20,0.75)", text: "#8CA4C4" },
};

export const AgentGraph: React.FC<Props> = ({ nodes }) => {
  const active = nodes.length > 0 ? nodes : DEFAULT_NODES;

  const depthMap = new Map<string, number>();
  const getDepth = (id: string, seen = new Set<string>()): number => {
    if (depthMap.has(id)) return depthMap.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const n = active.find((x) => x.task_id === id);
    if (!n || n.depends_on.length === 0) {
      depthMap.set(id, 0);
      return 0;
    }
    const d = 1 + Math.max(...n.depends_on.map((dep) => getDepth(dep, seen)));
    depthMap.set(id, d);
    return d;
  };
  active.forEach((n) => getDepth(n.task_id));

  const cols = new Map<number, AgentNode[]>();
  active.forEach((n) => {
    const d = depthMap.get(n.task_id) ?? 0;
    cols.set(d, [...(cols.get(d) ?? []), n]);
  });

  const maxCol = Math.max(1, ...Array.from(cols.keys()));
  const width = 640;
  const height = 210;
  const pos = new Map<string, { x: number; y: number }>();

  cols.forEach((group, colIdx) => {
    const x = 80 + (colIdx / Math.max(maxCol, 1)) * (width - 160);
    group.forEach((n, rowIdx) => {
      const y = ((rowIdx + 1) / (group.length + 1)) * height;
      pos.set(n.task_id, { x, y });
    });
  });

  return (
    <div className="hud-panel p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-[#00D4FF]" />
          <h3 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
            Active Agent Graph · Self-Healing DAG
          </h3>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-[#8CA4C4]">
          <span className="flex items-center gap-1"><i className="w-1.5 h-1.5 rounded-full bg-[#00D4FF] inline-block" />done</span>
          <span className="flex items-center gap-1"><i className="w-1.5 h-1.5 rounded-full bg-[#0A84FF] inline-block" />healed</span>
          <span className="flex items-center gap-1"><i className="w-1.5 h-1.5 rounded-full bg-[#FF4D6D] inline-block" />failed</span>
        </div>
      </div>

      <div className="w-full overflow-x-auto bg-[#060A12]/70 rounded-lg border border-[#00D4FF]/15">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48 min-w-[460px]">
          <defs>
            <marker id="arrowElectric" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#00D4FF" opacity="0.8" />
            </marker>
          </defs>

          {active.map((node) => {
            const dst = pos.get(node.task_id);
            if (!dst) return null;
            return node.depends_on.map((dep) => {
              const src = pos.get(dep);
              if (!src) return null;
              return (
                <path
                  key={`${dep}-${node.task_id}`}
                  d={`M ${src.x + 54} ${src.y} C ${(src.x + dst.x) / 2} ${src.y}, ${(src.x + dst.x) / 2} ${dst.y}, ${dst.x - 56} ${dst.y}`}
                  fill="none"
                  stroke={node.status === "healed" ? "#0A84FF" : "#00D4FF"}
                  strokeOpacity={node.status === "pending" ? 0.2 : 0.72}
                  strokeWidth={1.6}
                  markerEnd="url(#arrowElectric)"
                />
              );
            });
          })}

          {active.map((node) => {
            const p = pos.get(node.task_id);
            if (!p) return null;
            const st = STATUS_STYLE[node.status] ?? STATUS_STYLE.pending;
            return (
              <g key={node.id} transform={`translate(${p.x - 54}, ${p.y - 23})`}>
                <rect
                  width="108"
                  height="46"
                  rx="8"
                  fill={st.fill}
                  stroke={st.stroke}
                  strokeWidth="1.25"
                />
                <text
                  x="54"
                  y="19"
                  textAnchor="middle"
                  fill={st.text}
                  fontSize="9.5"
                  fontFamily="monospace"
                  fontWeight="700"
                >
                  {node.agent_role.replace("_", " ").toUpperCase()}
                </text>
                <text
                  x="54"
                  y="34"
                  textAnchor="middle"
                  fill="#8CA4C4"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {node.status} · a{node.attempt}
                  {node.latency_ms > 0 ? ` · ${node.latency_ms.toFixed(0)}ms` : ""}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
