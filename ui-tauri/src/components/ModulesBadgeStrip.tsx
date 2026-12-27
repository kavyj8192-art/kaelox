import React from "react";
import { Bot, Camera, Globe2, Newspaper, Plug, ShieldAlert, Sparkles, TrendingUp } from "lucide-react";
import type { ModuleStatusBase } from "../types";

interface Props {
  modules: ModuleStatusBase[];
  onOpenModule: (tab: "globe" | "horizon" | "livecam" | "apis" | "redteam" | "genui" | "ultron" | "trading") => void;
}

const STATE_STYLE: Record<string, string> = {
  ONLINE: "border-[#00D4FF]/60 bg-[#00D4FF]/14 text-[#E6F1FF]",
  IDLE: "border-[#0A84FF]/38 bg-[#0A84FF]/10 text-[#8CA4C4]",
  OFF: "border-[#00D4FF]/14 bg-[#070B14]/65 text-[#4D668A]",
  ERROR: "border-[#FF4D6D]/55 bg-[#FF4D6D]/14 text-[#FF8FA3]",
};

const DOT_STYLE: Record<string, string> = {
  ONLINE: "bg-[#00D4FF] shadow-[0_0_8px_#00D4FF]",
  IDLE: "bg-[#0A84FF]",
  OFF: "bg-[#4D668A]/50",
  ERROR: "bg-[#FF4D6D] shadow-[0_0_8px_#FF4D6D]",
};

export const ModulesBadgeStrip: React.FC<Props> = ({ modules, onOpenModule }) => {
  const meta = (name: string) => {
    if (name === "live_cam") return { label: "LiveCam", tab: "livecam" as const, icon: <Camera className="w-3 h-3" /> };
    if (name === "gods_eye") return { label: "God's Eye", tab: "globe" as const, icon: <Globe2 className="w-3 h-3" /> };
    if (name === "api_registry") return { label: "API Registry", tab: "apis" as const, icon: <Plug className="w-3 h-3" /> };
    if (name === "redteam_lab") return { label: "RedTeam Lab", tab: "redteam" as const, icon: <ShieldAlert className="w-3 h-3" /> };
    if (name === "genui") return { label: "GenUI", tab: "genui" as const, icon: <Sparkles className="w-3 h-3" /> };
    if (name === "openultron_pilot") return { label: "Ultron Pilot", tab: "ultron" as const, icon: <Bot className="w-3 h-3" /> };
    if (name === "trading_agents") return { label: "Market Res.", tab: "trading" as const, icon: <TrendingUp className="w-3 h-3" /> };
    return { label: "Horizon", tab: "horizon" as const, icon: <Newspaper className="w-3 h-3" /> };
  };

  return (
    <div className="hud-panel p-3 space-y-2">
      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.18em] text-[#8CA4C4]">
        <span>Optional Modules</span>
        <span className="text-[9px] text-[#4D668A]">SANDBOXED</span>
      </div>
      <div className="space-y-1.5">
        {modules.map((m) => {
          const info = meta(m.name);
          return (
            <button
              key={m.name}
              type="button"
              onClick={() => onOpenModule(info.tab)}
              className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-[10px] font-mono transition-all hover:border-[#00D4FF]/65 ${
                STATE_STYLE[m.state] ?? STATE_STYLE.OFF
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={m.state === "ONLINE" ? "text-[#00D4FF]" : ""}>{info.icon}</span>
                <span className="truncate font-semibold">{info.label}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {m.vram_used_mb > 0 && (
                  <span className="text-[9px] text-[#7CE8FF] tabular-nums">{m.vram_used_mb}MB</span>
                )}
                <span className="text-[9px] tracking-wider">{m.state}</span>
                <span className={`w-1.5 h-1.5 rounded-full ${DOT_STYLE[m.state] ?? DOT_STYLE.OFF}`} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
