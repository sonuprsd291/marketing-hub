"use client";
/** Opens or closes every <details> matching `selector` on the page (collapsible groups). */
export function ExpandAll({ selector }: { selector: string }) {
  const set = (open: boolean) => document.querySelectorAll<HTMLDetailsElement>(selector).forEach((d) => { d.open = open; });
  return <span className="inline-flex gap-1">
    <button type="button" className="btn btn-sm" onClick={() => set(true)}>Expand all</button>
    <button type="button" className="btn btn-sm" onClick={() => set(false)}>Collapse all</button>
  </span>;
}
