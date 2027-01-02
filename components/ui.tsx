import { Trend } from "./move-arrow";
import { ArrowUpRight, Inbox } from "lucide-react";
import Link from "@/components/client-link";
import { change, cn } from "@/lib/format";
import { FlashView } from "@/components/flash";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div className="min-w-0">
        <div className="page-eyebrow">Marketing workspace</div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-[34px]">{title}</h1>
        {description && <p className="mt-2 max-w-5xl text-sm leading-relaxed text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
  padded = true,
  id,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
  id?: string;
}) {
  return (
    <section id={id} className={cn("hub-card rounded-2xl border border-slate-200/80 bg-white", className)}>
      {(title || actions) && (
        <div className="card-heading">
          <h2 className="text-sm font-semibold text-gray-800">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? "p-5 sm:p-6" : ""}>{children}</div>
    </section>
  );
}

/** Details that most visits don't need: one line until it is opened. `hint` says what is inside. */
export function Fold({ title, hint, children, open, className, padded = true, id }: { title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; open?: boolean; className?: string; padded?: boolean; id?: string }) {
  return <details id={id} open={open} className={cn("fold hub-card", className)}>
    <summary><strong>{title}</strong>{hint && <span>{hint}</span>}</summary>
    <div className={padded ? "fold-body" : undefined}>{children}</div>
  </details>;
}

/** The first line in a Fold that holds a table: what the list is for, and where the work on it is done. */
export const FoldIntro = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-4 text-sm text-slate-600"><p className="min-w-[15rem] flex-1">{children}</p>{action}</div>;

export type NumberCell = { label: string; value: React.ReactNode; cur?: number; prev?: number; invert?: boolean; places?: boolean; hint?: React.ReactNode; href?: string };
/** A few numbers in one strip instead of a row of separate boxes. */
export function Numbers({ cells, className }: { cells: (NumberCell | false | null | undefined)[]; className?: string }) {
  return <dl className={cn("home-numbers", className)}>{cells.filter((c): c is NumberCell => !!c).map((c) => <div key={c.label}>
    <dt>{c.href ? <Link href={c.href} className="hover:underline">{c.label}</Link> : c.label}</dt>
    <dd>{c.value} {c.cur !== undefined && c.prev !== undefined && <Delta cur={c.cur} prev={c.prev} invert={c.invert} places={c.places} />}</dd>
    {c.hint && <dd className="number-hint">{c.hint}</dd>}
  </div>)}</dl>;
}

/** The change since the period before. Nothing when either figure is missing (undefined): a period without data is not a 0. */
export function Delta({ cur, prev, invert = false, places = false }: { cur?: number; prev?: number; invert?: boolean; places?: boolean }) {
  if (cur === undefined || prev === undefined) return null;
  if (places) {
    // Google position: show places moved, not a percentage. Lower is better, so a smaller number is "up". 0 is not a position: the site did not show.
    if (!cur || !prev) return null;
    const d = Math.round((prev - cur) * 10) / 10;
    if (Math.abs(d) < 0.1) return <span className="text-xs text-gray-400">no change</span>;
    return <Trend dir={d > 0 ? "up" : "down"} good={d > 0} title={`${d > 0 ? "Up" : "Down"} ${Math.abs(d)} place${Math.abs(d) === 1 ? "" : "s"}`}>{Math.abs(d).toFixed(1)}</Trend>;
  }
  const c = change(cur, prev);
  if (c === null) return <span className="text-xs text-gray-400">new</span>;
  if (Math.abs(c) < 0.5) return <span className="text-xs text-gray-400">±0%</span>;
  const good = invert ? c < 0 : c > 0;
  return <Trend dir={c > 0 ? "up" : "down"} good={good}>{Math.abs(c).toFixed(1)}%</Trend>;
}

export function Stat({
  label,
  value,
  cur,
  prev,
  invert,
  places,
  hint,
  href,
  active,
  hasData,
}: {
  label: string;
  value: React.ReactNode;
  cur?: number;
  prev?: number;
  invert?: boolean;
  /** Show the change in places (for Google positions) instead of a percentage. */
  places?: boolean;
  hint?: string;
  /** Makes the whole card a link (e.g. a filter). */
  href?: string;
  active?: boolean;
  /** Whether this period has data. Left out, 0 in both periods is taken for no data, so pass it where that can be a real 0. */
  hasData?: boolean;
}) {
  const noData = hasData === undefined ? cur === 0 && prev === 0 : !hasData;
  // Words in place of a figure ("Too little data") wrap on a narrow phone instead of being cut off.
  const words = typeof value === "string" && !/\d/.test(value);
  const body = <>
    <div className="stat-label">{label}<ArrowUpRight size={14} aria-hidden="true" /></div>
    <div className={cn("stat-value", words && "whitespace-normal!")}>{noData ? "—" : value}</div>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {noData && <span className="text-xs text-gray-400">No data in this period</span>}
      {!noData && cur !== undefined && prev !== undefined && <Delta cur={cur} prev={prev} invert={invert} places={places} />}
      {hint && !noData && <span className="text-xs text-gray-400">{hint}</span>}
    </div>
  </>;
  return href
    ? <Link href={href} className={cn("stat-card block", active && "is-active")} aria-current={active ? "true" : undefined}>{body}</Link>
    : <div className="stat-card">{body}</div>;
}

/** The one thing to do next, the same on every overview. */
export function NextStepCard({ label = "Do this next", title, children, action }: { label?: string; title: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode }) {
  return <section className="next-step" aria-labelledby="next-step">
    <div className="min-w-0 flex-1">
      <p className="next-step-label">{label}</p>
      <h2 id="next-step">{title}</h2>
      {children && <div className="next-step-text">{children}</div>}
    </div>
    {action}
  </section>;
}

const tones = {
  gray: "bg-gray-100 text-gray-700",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
} as const;

export function Badge({ tone = "gray", children }: { tone?: keyof typeof tones; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-transparent", tones[tone])}>
      {children}
    </span>
  );
}

export const statusTone = (s: string): keyof typeof tones =>
  (
    ({
      sent: "green",
      published: "green",
      success: "green",
      done: "green",
      scheduled: "blue",
      approved: "blue",
      draft: "amber",
      new: "amber",
      running: "indigo",
      publishing: "indigo",
      partial: "amber",
      warning: "amber",
      failed: "red",
      error: "red",
      critical: "red",
    }) as Record<string, keyof typeof tones>
  )[s] ?? "gray";

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty-state rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-10 text-center">
      <span className="empty-icon"><Inbox size={21}/></span>
      <p className="empty-title">{title}</p>
      {children && <div className="mt-2 text-sm text-gray-500">{children}</div>}
    </div>
  );
}

/** stack: on phones each row becomes a small card instead of a sideways-scrolling table. */
export function Table({ head, children, align, stack }: { head: string[]; children: React.ReactNode; align?: ("left" | "right")[]; stack?: boolean }) {
  return (
    <div className={cn("data-table overflow-x-auto", stack && "table-stack")}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-500">
            {head.map((h, i) => (
              <th key={h + i} className={cn("whitespace-nowrap px-4 py-2.5 font-medium", align?.[i] === "right" && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 [&_td]:px-4 [&_td]:py-2.5">{children}</tbody>
      </table>
    </div>
  );
}

export function Flash({ sp }: { sp: { ok?: string | string[]; error?: string | string[] } }) {
  const ok = Array.isArray(sp.ok) ? sp.ok[0] : sp.ok;
  const error = Array.isArray(sp.error) ? sp.error[0] : sp.error;
  if (!ok && !error) return null;
  return <FlashView ok={ok} error={error} />;
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-gray-200">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
            t.key === active ? "border-indigo-600 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-800",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="field-note">{hint}</span>}
    </label>
  );
}
