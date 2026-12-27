import React from "react";
import { Cpu, MemoryStick, Thermometer, Zap } from "lucide-react";
import type { TelemetrySnapshot } from "../types";

interface Props {
  telemetry: TelemetrySnapshot | null;
  history: TelemetrySnapshot[];
}

export const TelemetryGauges: React.FC<Props> = ({ telemetry, history }) => {
  const cpu = telemetry?.cpu_percent ?? 0;
  const ramPct =
    telemetry && telemetry.ram_total_mb > 0
      ? (telemetry.ram_used_mb / telemetry.ram_total_mb) * 100
      : 0;
  const vramPct =
    telemetry && telemetry.gpu_available && telemetry.vram_total_mb > 0
      ? (telemetry.vram_used_mb / telemetry.vram_total_mb) * 100
      : 0;
  const temp = telemetry?.thermal_celsius ?? 0;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      <GaugeCard
        title="CPU LOAD"
        value={`${cpu.toFixed(1)}%`}
        sub={`${telemetry?.cpu_cores ?? "—"} cores · load ${telemetry?.load_avg_1m?.toFixed(2) ?? "0.00"}`}
        percent={cpu}
        color="#00D4FF"
        icon={<Cpu className="w-3.5 h-3.5 text-[#00D4FF]" />}
        spark={history.map((h) => h.cpu_percent)}
      />
      <GaugeCard
        title="MEMORY"
        value={`${ramPct.toFixed(1)}%`}
        sub={
          telemetry
            ? `${(telemetry.ram_used_mb / 1024).toFixed(1)} / ${(telemetry.ram_total_mb / 1024).toFixed(1)} GiB`
            : "—"
        }
        percent={ramPct}
        color="#0A84FF"
        icon={<MemoryStick className="w-3.5 h-3.5 text-[#0A84FF]" />}
        spark={history.map((h) => (h.ram_total_mb ? (h.ram_used_mb / h.ram_total_mb) * 100 : 0))}
      />
      <GaugeCard
        title="GPU / VRAM"
        value={telemetry?.gpu_available ? `${vramPct.toFixed(0)}%` : "CPU MODE"}
        sub={
          telemetry?.gpu_available
            ? `${telemetry.vram_used_mb}/${telemetry.vram_total_mb} MiB`
            : "nvidia-smi fallback"
        }
        percent={telemetry?.gpu_available ? vramPct : 0}
        color="#38BDF8"
        icon={<Zap className="w-3.5 h-3.5 text-[#38BDF8]" />}
        spark={history.map((h) => (h.vram_total_mb ? (h.vram_used_mb / h.vram_total_mb) * 100 : 6))}
      />
      <GaugeCard
        title="THERMAL"
        value={`${temp.toFixed(1)}°C`}
        sub={telemetry?.scaling.tier?.toUpperCase() ?? "BALANCED"}
        percent={Math.min(100, (temp / 100) * 100)}
        color={temp >= 82 ? "#FF4D6D" : "#00D4FF"}
        icon={<Thermometer className="w-3.5 h-3.5 text-[#00D4FF]" />}
        spark={history.map((h) => h.thermal_celsius)}
      />
    </div>
  );
};

const GaugeCard: React.FC<{
  title: string;
  value: string;
  sub: string;
  percent: number;
  color: string;
  icon: React.ReactNode;
  spark: number[];
}> = ({ title, value, sub, percent, color, icon, spark }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const points = spark
    .slice(-24)
    .map((v, i, arr) => {
      const x = arr.length <= 1 ? 100 : (i / (arr.length - 1)) * 100;
      const y = 26 - Math.max(2, Math.min(24, (v / 100) * 24));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="hud-panel p-3 flex flex-col justify-between gap-1.5 min-w-0">
      <div className="flex items-center justify-between">
        <span className="text-[9px] font-mono tracking-[0.18em] text-[#4D668A]">{title}</span>
        {icon}
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-lg font-mono font-semibold text-[#E6F1FF] tabular-nums truncate">
          {value}
        </span>
        <svg viewBox="0 0 100 28" className="w-16 h-6 shrink-0 opacity-90">
          {points && (
            <polyline
              fill="none"
              stroke={color}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={points}
            />
          )}
        </svg>
      </div>
      <div className="w-full h-1 bg-[#070B14] rounded-full overflow-hidden border border-[#00D4FF]/10">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${clamped}%`, backgroundColor: color }}
        />
      </div>
      <p className="text-[9px] font-mono text-[#4D668A] truncate">{sub}</p>
    </div>
  );
};
