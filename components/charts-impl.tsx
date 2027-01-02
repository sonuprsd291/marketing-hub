"use client";

import { useSyncExternalStore } from "react";

const subscribeMotion = (cb: () => void) => { const m = window.matchMedia("(prefers-reduced-motion: reduce)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12-04" as the Hub writes a day everywhere else: "4 Dec". Any other label stays as it is. */
const dayLabel = (v: unknown) => { const m = /^(\d{2})-(\d{2})$/.exec(String(v ?? "")); return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : String(v ?? ""); };

export type Series = { key: string; label: string; color: string; type?: "line" | "bar"; axis?: "left" | "right"; dashed?: boolean };

export function TrendChart({ data, series, height = 260 }: { data: Record<string, number | string | null>[]; series: Series[]; height?: number }) {
  const reduceMotion = useSyncExternalStore(subscribeMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => true);
  const hasRight = series.some((s) => s.axis === "right");
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: hasRight ? 8 : 16, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#EEF0F3" vertical={false} />
          <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: "#646B78" }} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#646B78" }} tickLine={false} axisLine={false} width={48} />
          {hasRight && (
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: "#646B78" }} tickLine={false} axisLine={false} width={40} />
          )}
          <Tooltip labelFormatter={dayLabel} contentStyle={{ fontSize: 12, borderRadius: 12, border: "1px solid #E4E6EB", boxShadow: "0 12px 28px #10182814" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {series.map((s) =>
            s.type === "bar" ? (
              <Bar isAnimationActive={!reduceMotion} animationDuration={300} key={s.key} yAxisId={s.axis ?? "left"} dataKey={s.key} name={s.label} fill={s.color} radius={[3, 3, 0, 0]} maxBarSize={18} />
            ) : (
              <Line isAnimationActive={!reduceMotion} animationDuration={300} key={s.key} yAxisId={s.axis ?? "left"} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={s.dashed ? 1.75 : 2.5} strokeDasharray={s.dashed ? "5 4" : undefined} dot={false} connectNulls />
            ),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
