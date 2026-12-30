"use client";
import { useCallback, useEffect, useRef } from "react";

/** The report exactly as the client gets it, as tall as its content, so the page scrolls once instead of twice. */
export function ReportFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const fit = useCallback(() => {
    const f = ref.current, body = f?.contentDocument?.body;
    if (!f || !body) return;
    // The report is made for email width: on a phone, shrink it to fit instead of cutting its right side off.
    const root = f.contentDocument!.documentElement;
    root.style.zoom = "1";
    const zoom = Math.min(1, f.clientWidth / root.scrollWidth);
    root.style.zoom = String(zoom);
    f.style.height = `${Math.max(Math.ceil(body.getBoundingClientRect().height * (zoom < 1 && body.getBoundingClientRect().width > f.clientWidth + 2 ? zoom : 1)), 320)}px`;
  }, []);
  useEffect(() => {
    // The frame may finish loading before React attaches onLoad, so measure once now too.
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);
  return <iframe ref={ref} srcDoc={html} onLoad={fit} className="report-frame" title="Report preview" />;
}
