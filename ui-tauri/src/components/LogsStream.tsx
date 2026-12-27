import React, { useState } from "react";
import { Terminal, Search } from "lucide-react";
import type { KaeloxEvent } from "../types";

interface Props {
  events: KaeloxEvent[];
}

const SEV_COLOR: Record<string, string> = {
  security: "text-[#5CE1FF]",
  error: "text-[#FF8FA3]",
  warn: "text-[#5BA8FF]",
  info: "text-[#00D4FF]",
  debug: "text-[#4D668A]",
};

const FILTERS = ["all", "info", "security", "warn", "error"] as const;

export const LogsStream: React.FC<Props> = ({ events }) => {
  const [sev, setSev] = useState<(typeof FILTERS)[number]>("all");
  const [query, setQuery] = useState("");

  const filtered = events
    .filter((ev) => (sev === "all" ? true : ev.severity === sev))
    .filter((ev) =>
      query.trim() === ""
        ? true
        : `${ev.topic} ${ev.source} ${JSON.stringify(ev.payload)}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
    )
    .slice()
    .reverse();

  return (
    <div className="hud-panel p-4 flex flex-col gap-2.5 h-80">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#00D4FF]" />
          <h3 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
            EventBus Telemetry Stream
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3 h-3 text-[#4D668A] absolute left-2 top-1.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="filter..."
              className="hud-input rounded px-6 py-0.5 text-[10px] font-mono w-28"
            />
          </div>
          <div className="flex gap-1">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSev(f)}
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded uppercase transition-all ${
                  sev === f
                    ? "bg-[#00D4FF]/18 border border-[#00D4FF]/55 text-[#E6F1FF]"
                    : "border border-[#00D4FF]/14 text-[#4D668A] hover:text-[#E6F1FF]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto hud-scrollbar bg-[#060A12]/80 border border-[#00D4FF]/15 rounded-lg p-2.5 font-mono text-[11px] space-y-1">
        {filtered.length === 0 ? (
          <p className="text-[#4D668A]">No matching live daemon events.</p>
        ) : (
          filtered.map((ev) => (
            <div key={ev.id} className="flex items-start gap-2 border-b border-[#00D4FF]/10 pb-1">
              <span className="text-[#4D668A] shrink-0 tabular-nums">
                {new Date(ev.timestamp_ms).toLocaleTimeString()}
              </span>
              <span className={`uppercase shrink-0 w-16 ${SEV_COLOR[ev.severity] ?? "text-[#8CA4C4]"}`}>
                [{ev.severity}]
              </span>
              <span className="text-[#7CE8FF] shrink-0">{ev.topic}</span>
              <span className="text-[#8CA4C4] truncate">{JSON.stringify(ev.payload)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
