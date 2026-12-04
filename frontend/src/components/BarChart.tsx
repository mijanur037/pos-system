"use client";

import { useState } from "react";

const BAR = "#257de0"; // reference sequential blue, validated >= 3:1 on white

export type BarDatum = { label: string; value: number; tooltip: string };

/**
 * Single-series vertical bar chart: thin rounded bars on a recessive grid,
 * per-bar hover tooltip, and an accessible table fallback.
 */
export default function BarChart({
  data,
  title,
  format,
  height = 200,
}: {
  data: BarDatum[];
  title: string;
  format: (v: number) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  const ticks = [0, 0.5, 1].map((t) => t * max);
  const labelEvery = Math.ceil(data.length / 10);

  return (
    <div>
      <div className="mb-3 flex items-center">
        <h2 className="font-semibold">{title}</h2>
        <button className="ml-auto text-xs text-slate-500 hover:text-slate-800" onClick={() => setShowTable((s) => !s)}>
          {showTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <tbody>
              {data.map((d) => (
                <tr key={d.label} className="border-t border-slate-100">
                  <td className="py-1">{d.label}</td>
                  <td className="py-1 text-right tabular-nums">{format(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2" role="img" aria-label={`${title} bar chart`}>
          <div className="flex flex-col justify-between pb-5 text-right text-[10px] text-slate-400" style={{ height }}>
            {[...ticks].reverse().map((t) => (
              <span key={t}>{format(t)}</span>
            ))}
          </div>
          <div className="relative flex-1">
            {/* recessive gridlines */}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: height - 20 }}>
              {ticks.map((t) => (
                <div key={t} className="border-t border-slate-100" />
              ))}
            </div>
            <div className="relative flex items-end gap-[2px]" style={{ height: height - 20 }}>
              {data.map((d, i) => (
                <div
                  key={d.label}
                  className="relative flex h-full flex-1 items-end justify-center"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  <div
                    className="w-full max-w-8 rounded-t-[4px] transition-opacity"
                    style={{
                      height: `${(d.value / max) * 100}%`,
                      minHeight: d.value > 0 ? 2 : 0,
                      background: BAR,
                      opacity: hover === null || hover === i ? 1 : 0.45,
                    }}
                  />
                  {hover === i && (
                    <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow">
                      {d.tooltip}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-[2px]">
              {data.map((d, i) => (
                <div key={d.label} className="flex-1 truncate text-center text-[10px] text-slate-500">
                  {i % labelEvery === 0 ? d.label : ""}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Horizontal magnitude bars for a ranked breakdown (single hue, value labelled in text ink). */
export function HBarList({
  rows,
  format,
}: {
  rows: { key: string; value: number; sub?: string }[];
  format: (v: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-slate-500">No data for this period.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} title={`${r.key}: ${format(r.value)}${r.sub ? ` · ${r.sub}` : ""}`}>
          <div className="mb-1 flex justify-between gap-2 text-sm">
            <span className="truncate capitalize">{r.key}</span>
            <span className="shrink-0 tabular-nums text-slate-700">
              {format(r.value)}
              {r.sub && <span className="ml-2 text-xs text-slate-400">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: BAR }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
