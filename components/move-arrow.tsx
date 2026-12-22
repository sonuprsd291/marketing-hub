/** Small line arrows used across the app. They take their colour from the text around them. */
const PATH = { up: "M3 9 9 3M4.2 3H9v4.8", down: "M3 3l6 6M9 4.2V9H4.2", sortUp: "M6 9.5v-7M3.2 5.2 6 2.4l2.8 2.8", sortDown: "M6 2.5v7M3.2 6.8 6 9.6l2.8-2.8" } as const;
function Line({ d, className }: { d: string; className: string }) {
  return <svg className={className} width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}
/** A move up or down, for positions and changes. */
export const MoveArrow = ({ dir, className = "" }: { dir: "up" | "down"; className?: string }) => <Line d={PATH[dir]} className={`move-arrow ${className}`} />;
/** Opens somewhere else. */
export const OutArrow = () => <Line d={PATH.up} className="out-arrow" />;
/** The column a table is sorted by. */
export const SortArrow = ({ dir }: { dir: "up" | "down" }) => <Line d={PATH[dir === "up" ? "sortUp" : "sortDown"]} className="sort-arrow" />;

/** A change against an earlier period. `good` sets the colour, `dir` the arrow, so a falling cost can be good. */
export function Trend({ dir, good, title, children }: { dir: "up" | "down"; good: boolean; title?: string; children: React.ReactNode }) {
  return <span className={`trend ${good ? "trend-good" : "trend-bad"}`} title={title}><MoveArrow dir={dir} />{children}</span>;
}
