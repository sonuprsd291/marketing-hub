/** Shown the moment a page is opened, while its data loads. Shapes follow the usual page: title, figures, a main card. */
export function PageSkeleton({ label = "Loading page", stats = 4, compact = false }: { label?: string; stats?: number; compact?: boolean }) {
  return <div role="status" aria-label={label} className="page-skeleton space-y-6">
    <span className="sr-only">{label}…</span>
    {!compact && <div className="space-y-3"><div className="skeleton h-8 w-56" /><div className="skeleton h-4 w-full max-w-xl" /></div>}
    {stats > 0 && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: stats }, (_, n) => <div key={n} className="skeleton h-24" />)}</div>}
    <div className="skeleton-card"><div className="skeleton h-5 w-40" /><div className="skeleton h-3 w-full" /><div className="skeleton h-3 w-11/12" /><div className="skeleton h-3 w-4/5" /><div className="skeleton h-40 w-full" /></div>
  </div>;
}
