"use client";
import dynamic from "next/dynamic";
import type { Series } from "./charts-impl";
export type { Series };

// The chart library (~110 KB) loads after the page is visible, so pages paint and respond first.
const Impl = dynamic(() => import("./charts-impl").then((m) => m.TrendChart), { ssr: false, loading: () => <div className="skeleton h-full w-full" aria-hidden="true" /> });

export function TrendChart(props: { data: Record<string, number | string | null>[]; series: Series[]; height?: number }) {
  return <div style={{ height: props.height ?? 260 }}><Impl {...props} /></div>;
}
