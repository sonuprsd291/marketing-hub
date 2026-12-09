import Link from "@/components/client-link";
import type { StepState } from "@/lib/steps-state";
export { withCurrent, atStep } from "@/lib/steps-state";

export type Step = { title: string; text?: string; state: StepState; href?: string; count?: number | string };

/** Compact "on this page" guide at the top of each tool, under the SEO step bar. The current step is highlighted; hover for details. */
export function Steps({ steps, label = "How it works" }: { steps: Step[]; label?: string }) {
  return (
    <nav aria-label={label} className="seo-steps mb-6">
      <span className="seo-steps-label">On this page</span>
      <ol>
        {steps.map((s, i) => {
          const inner = <>
            <span className="seo-step-num" aria-hidden>{s.state === "done" ? "✓" : i + 1}</span>
            <span className="min-w-0"><span className="seo-step-title">{s.title}{s.count !== undefined && s.count !== 0 && <span className="seo-step-count">{s.count}</span>}</span>{s.text && <span className="seo-step-text">{s.text}</span>}</span>
          </>;
          return <li key={i} className={`seo-step is-${s.state}`} aria-current={s.state === "now" ? "step" : undefined} title={s.text}>{s.href ? <Link href={s.href}>{inner}</Link> : <div>{inner}</div>}</li>;
        })}
      </ol>
    </nav>
  );
}

/** Small "Step 2" label for a section title. */
export const stepTitle = (n: number, title: string) => <span className="inline-flex items-center gap-2"><span className="seo-step-chip">{n}</span>{title}</span>;
