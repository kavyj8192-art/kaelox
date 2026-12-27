import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowUpDown, CheckCircle2, ExternalLink, Info, ShieldAlert } from "lucide-react";
import { parseGenUiMessage } from "./parser";
import type { GenUiNode } from "./schemas";

interface Props {
  source: string;
  streaming?: boolean;
  onActionCommand?: (cmd: string) => void;
}

const STATUS_DOT: Record<string, string> = {
  ok: "bg-[#00D4FF] shadow-[0_0_8px_#00D4FF]",
  warn: "bg-[#0A84FF] shadow-[0_0_6px_#0A84FF]",
  alert: "bg-[#FF4D6D] shadow-[0_0_8px_#FF4D6D]",
  idle: "bg-[#4D668A]",
};

const SparklineSvg: React.FC<{ values: number[]; unit?: string }> = ({ values, unit }) => {
  const w = 320;
  const h = 58;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => {
    const x = (i / Math.max(1, values.length - 1)) * (w - 8) + 4;
    const y = h - 8 - ((v - min) / span) * (h - 16);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `4,${h - 4} ${pts.join(" ")} ${w - 4},${h - 4}`;
  const latest = values[values.length - 1];

  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14 overflow-visible">
        <defs>
          <linearGradient id="kaeloxSparkGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00D4FF" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#070B14" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={area} fill="url(#kaeloxSparkGrad)" />
        <polyline
          points={pts.join(" ")}
          fill="none"
          stroke="#00D4FF"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {values.map((v, i) => {
          const [cx, cy] = pts[i].split(",");
          return (
            <circle key={i} cx={cx} cy={cy} r={i === values.length - 1 ? 3.2 : 1.8} fill="#E6F1FF">
              <title>{`${v}${unit ?? ""}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="flex items-center justify-between text-[9px] font-mono text-[#4D668A] tabular-nums">
        <span>min {min}{unit ?? ""}</span>
        <span className="text-[#7CE8FF]">latest {latest}{unit ?? ""}</span>
        <span>max {max}{unit ?? ""}</span>
      </div>
    </div>
  );
};

const InteractiveTable: React.FC<{
  title: string;
  columns: string[];
  rows: string[][];
  badge?: string;
}> = ({ title, columns, rows, badge }) => {
  const [filter, setFilter] = useState("");
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [asc, setAsc] = useState(true);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)))
      : rows;
    if (sortCol === null) return filtered;
    return [...filtered].sort((a, b) => {
      const av = a[sortCol] ?? "";
      const bv = b[sortCol] ?? "";
      const an = Number(av);
      const bn = Number(bv);
      const cmp = !Number.isNaN(an) && !Number.isNaN(bn) ? an - bn : av.localeCompare(bv);
      return asc ? cmp : -cmp;
    });
  }, [asc, filter, rows, sortCol]);

  const onSort = (colIdx: number) => {
    if (sortCol === colIdx) setAsc((v) => !v);
    else {
      setSortCol(colIdx);
      setAsc(true);
    }
  };

  return (
    <div className="rounded-lg border border-[#00D4FF]/22 bg-[#060B15]/90 overflow-hidden">
      <div className="px-3 py-2 border-b border-[#00D4FF]/14 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#E6F1FF]">
          <span>{title}</span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded border border-[#00D4FF]/35 bg-[#00D4FF]/10 text-[#7CE8FF] text-[8px]">
              {badge}
            </span>
          )}
        </div>
        {rows.length > 3 && (
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter rows..."
            className="hud-input rounded px-2 py-0.5 text-[10px] w-32"
          />
        )}
      </div>
      <div className="overflow-x-auto hud-scrollbar">
        <table className="w-full text-left font-mono text-[10px]">
          <thead className="bg-[#070E1C] text-[#8CA4C4]">
            <tr>
              {columns.map((col, idx) => (
                <th key={col} className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSort(idx)}
                    className="inline-flex items-center gap-1 hover:text-[#00D4FF]"
                  >
                    {col}
                    <ArrowUpDown className="w-2.5 h-2.5 opacity-60" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#00D4FF]/10">
            {visible.map((row, ri) => (
              <tr key={ri} className="hover:bg-[#00D4FF]/5 transition-colors">
                {columns.map((_, ci) => (
                  <td key={ci} className="px-2.5 py-1.5 text-[#E6F1FF] align-top">
                    {row[ci] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const ActionCard: React.FC<{
  props: Extract<GenUiNode, { component: "ActionForm" }>["props"];
  onActionCommand?: (cmd: string) => void;
}> = ({ props, onActionCommand }) => {
  const [state, setState] = useState<"pending" | "confirmed" | "cancelled">("pending");
  const isHigh = props.severity === "high";

  return (
    <div
      className={`rounded-lg border p-3 space-y-2 ${
        isHigh
          ? "border-[#FF4D6D]/45 bg-[#190D16]/75"
          : "border-[#00D4FF]/35 bg-[#081224]/85"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-mono font-semibold text-[#E6F1FF]">
          {isHigh ? (
            <ShieldAlert className="w-3.5 h-3.5 text-[#FF8FA3]" />
          ) : (
            <Info className="w-3.5 h-3.5 text-[#00D4FF]" />
          )}
          {props.title}
        </div>
        <span className="text-[8px] font-mono uppercase px-1.5 py-0.5 rounded border border-[#00D4FF]/30 text-[#7CE8FF]">
          {state}
        </span>
      </div>
      <p className="text-[11px] font-mono text-[#8CA4C4]">{props.description}</p>
      {state === "pending" ? (
        <div className="flex items-center gap-2 pt-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => {
              setState("confirmed");
              onActionCommand?.(props.action_command);
            }}
            className="px-3 py-1 rounded-md hud-btn-primary"
          >
            {props.confirm_label}
          </button>
          <button
            type="button"
            onClick={() => setState("cancelled")}
            className="px-3 py-1 rounded-md hud-btn-ghost"
          >
            {props.cancel_label ?? "Cancel"}
          </button>
        </div>
      ) : (
        <div className="text-[10px] font-mono text-[#7CE8FF]">
          {state === "confirmed" ? `Dispatched: ${props.action_command}` : "Action cancelled."}
        </div>
      )}
    </div>
  );
};

export const GenUiRenderer: React.FC<Props> = ({ source, streaming = false, onActionCommand }) => {
  const parsed = useMemo(() => parseGenUiMessage(source, streaming), [source, streaming]);

  if (!parsed.hasFence) return null;

  // Graceful plain-text fallback when invalid syntax leaves zero valid nodes
  if (parsed.usedFallback) {
    return (
      <div className="mt-2 rounded-lg border border-[#0A84FF]/35 bg-[#060B15]/85 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[9px] font-mono text-[#8CA4C4]">
          <span className="inline-flex items-center gap-1 text-[#00D4FF]">
            <AlertTriangle className="w-3 h-3" />
            GENUI PLAIN-TEXT FALLBACK
          </span>
          <span>{parsed.errors.length} validation issue(s)</span>
        </div>
        <pre className="text-[11px] font-mono text-[#E6F1FF] whitespace-pre-wrap break-words">
          {parsed.rawBlock || source}
        </pre>
      </div>
    );
  }

  const telemetryCards = parsed.nodes.filter(
    (n): n is Extract<GenUiNode, { component: "TelemetryCard" }> => n.component === "TelemetryCard",
  );
  const otherNodes = parsed.nodes.filter((n) => n.component !== "TelemetryCard");

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center justify-between text-[9px] font-mono text-[#4D668A]">
        <span className="inline-flex items-center gap-1.5 text-[#7CE8FF]">
          <span
            className={`w-1.5 h-1.5 rounded-full bg-[#00D4FF] ${parsed.streaming ? "animate-pulse" : ""}`}
          />
          GENUI · {parsed.nodes.length} COMPONENT(S)
          {parsed.streaming ? " · STREAMING..." : " · ZOD VERIFIED"}
        </span>
        {parsed.errors.length > 0 && (
          <span className="text-[#FF8FA3]">{parsed.errors.length} skipped</span>
        )}
      </div>

      {/* Telemetry Cards Grid */}
      {telemetryCards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {telemetryCards.map((node, i) => (
            <div
              key={`tel-${i}`}
              className="rounded-lg border border-[#00D4FF]/22 bg-[#070E1C]/90 px-3 py-2.5 space-y-1"
            >
              <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-[#8CA4C4]">
                <span>{node.props.label}</span>
                <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[node.props.status]}`} />
              </div>
              <div className="flex items-baseline gap-1 font-mono tabular-nums">
                <span className="text-lg font-semibold text-[#E6F1FF]">{node.props.value}</span>
                {node.props.unit && (
                  <span className="text-[10px] text-[#00D4FF]">{node.props.unit}</span>
                )}
              </div>
              {node.props.percent !== undefined && (
                <div className="h-1 w-full bg-[#0D1527] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${node.props.percent}%`,
                      background: "linear-gradient(90deg, #0A84FF, #00D4FF)",
                    }}
                  />
                </div>
              )}
              {node.props.sub && (
                <div className="text-[9px] font-mono text-[#4D668A] truncate">{node.props.sub}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Remaining Registered Components */}
      {otherNodes.map((node, idx) => {
        if (node.component === "SparklineChart") {
          return (
            <div
              key={`oth-${idx}`}
              className="rounded-lg border border-[#00D4FF]/22 bg-[#070E1C]/90 px-3 py-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between text-[10px] font-mono text-[#E6F1FF]">
                <span className="uppercase tracking-[0.14em]">{node.props.title}</span>
                {node.props.caption && (
                  <span className="text-[9px] text-[#4D668A]">{node.props.caption}</span>
                )}
              </div>
              <SparklineSvg values={node.props.values} unit={node.props.unit} />
            </div>
          );
        }

        if (node.component === "DataTable") {
          return (
            <InteractiveTable
              key={`oth-${idx}`}
              title={node.props.title}
              columns={node.props.columns}
              rows={node.props.rows}
              badge={node.props.badge}
            />
          );
        }

        if (node.component === "ActionForm") {
          return <ActionCard key={`oth-${idx}`} props={node.props} onActionCommand={onActionCommand} />;
        }

        if (node.component === "BriefingCard") {
          return (
            <div
              key={`oth-${idx}`}
              className="rounded-lg border border-[#00D4FF]/20 bg-[#070E1C]/88 px-3 py-2.5 space-y-1"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-[11px] font-mono font-semibold text-[#E6F1FF]">
                  {node.props.title}
                </div>
                {node.props.score !== undefined && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-[#00D4FF]/45 bg-[#00D4FF]/12 text-[#7CE8FF] shrink-0 tabular-nums">
                    {node.props.score.toFixed(1)}
                  </span>
                )}
              </div>
              {node.props.summary && (
                <p className="text-[10px] font-mono text-[#8CA4C4] leading-relaxed">{node.props.summary}</p>
              )}
              <div className="flex items-center justify-between gap-2 text-[9px] font-mono text-[#4D668A]">
                <div className="flex items-center gap-2">
                  {node.props.source && <span>{node.props.source}</span>}
                  {node.props.tag && (
                    <span className="px-1 py-0.2 rounded border border-[#0A84FF]/30 text-[#7CE8FF]">
                      {node.props.tag}
                    </span>
                  )}
                </div>
                {node.props.url && (
                  <a
                    href={node.props.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#00D4FF] hover:underline"
                  >
                    Source <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
            </div>
          );
        }

        // Notice
        const isOk = node.props.tone === "ok";
        const isErr = node.props.tone === "error";
        return (
          <div
            key={`oth-${idx}`}
            className={`rounded-md border px-2.5 py-1.5 text-[10px] font-mono flex items-center gap-2 ${
              isErr
                ? "border-[#FF4D6D]/45 bg-[#1A0D16]/75 text-[#FF8FA3]"
                : isOk
                  ? "border-[#00D4FF]/35 bg-[#00D4FF]/10 text-[#7CE8FF]"
                  : "border-[#0A84FF]/28 bg-[#0A84FF]/10 text-[#8CA4C4]"
            }`}
          >
            {isOk ? (
              <CheckCircle2 className="w-3 h-3 text-[#00D4FF] shrink-0" />
            ) : isErr ? (
              <AlertTriangle className="w-3 h-3 shrink-0" />
            ) : (
              <Info className="w-3 h-3 text-[#00D4FF] shrink-0" />
            )}
            <span>{node.props.text}</span>
          </div>
        );
      })}
    </div>
  );
};
