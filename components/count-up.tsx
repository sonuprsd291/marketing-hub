"use client";

import { useEffect } from "react";
import { countable, easeOut, figureAt, splitFigure } from "@/lib/count-up";
import { hasNavigated } from "./nav-progress";

/**
 * Key figures (.stat-value) count up when you open a page inside the app. Figures from the first,
 * server-rendered load (including parts that stream in later) stay still, and the final text is always
 * exactly what the server sent. Stops at once if React changes the figure, and for reduced motion.
 */
export function CountUp() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new WeakSet<Element>();
    document.querySelectorAll(".stat-value").forEach((el) => seen.add(el));
    const run = (el: Element) => {
      if (seen.has(el)) return;
      seen.add(el);
      // The first load streams in server HTML that React still has to match: never touch it.
      if (!hasNavigated()) return;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (countable(n.nodeValue ?? "")) nodes.push(n as Text);
      if (!nodes.length) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const jobs = nodes.map((node) => ({ node, final: node.nodeValue!, parts: splitFigure(node.nodeValue!), wrote: "", stop: false }));
      const start = performance.now(), duration = 650;
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        for (const job of jobs) {
          if (job.stop) continue;
          if (job.node.nodeValue !== job.wrote) { job.stop = true; continue; } // React updated it: leave it alone
          job.wrote = t >= 1 ? job.final : figureAt(job.parts, easeOut(t));
          job.node.nodeValue = job.wrote;
        }
        if (t < 1) requestAnimationFrame(step);
      };
      for (const job of jobs) { job.wrote = figureAt(job.parts, 0); job.node.nodeValue = job.wrote; }
      requestAnimationFrame(step);
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.matches(".stat-value")) run(node);
        node.querySelectorAll(".stat-value").forEach(run);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
