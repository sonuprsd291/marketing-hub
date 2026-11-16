export default function Loading() {
  return <div role="status" aria-label="Loading workspace" className="space-y-6"><span className="sr-only">Loading workspace…</span><div className="skeleton h-9 w-52"/><div className="skeleton h-4 w-3/5"/><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[1,2,3,4].map(n => <div key={n} className="skeleton h-28"/>)}</div><div className="skeleton h-72"/></div>;
}
