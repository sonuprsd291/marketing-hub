export function money(value: number, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: value >= 100 ? 0 : 2,
    }).format(value || 0);
  } catch {
    return `${currency} ${(value || 0).toFixed(2)}`;
  }
}

export const num = (v: number, digits = 0) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(v || 0);

export const pct = (v: number, digits = 2) => `${(v || 0).toFixed(digits)}%`;

/** Percentage change from b to a. null when b is 0. */
export function change(a: number, b: number): number | null {
  if (!b) return a ? null : 0;
  return ((a - b) / Math.abs(b)) * 100;
}

export function changeLabel(a: number, b: number) {
  const c = change(a, b);
  if (c === null) return "new";
  return `${c >= 0 ? "+" : ""}${c.toFixed(1)}%`;
}

/** A rate as text. An unknown one (null) is a dash, or `none`, and never 0. */
export const rateText = (v: number | null, show: (v: number) => string, none = "—") => (v === null ? none : show(v));
/** A tile for a rate that can be unknown (null): a dash, and a change only when both periods have a figure. */
export const rateCell = (now: number | null, before: number | null, show: (v: number) => string) => ({ value: rateText(now, show), cur: now ?? undefined, prev: before ?? undefined });

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export const safeDiv = (a: number, b: number) => (b ? a / b : 0);

/** "1 client", "3 clients"; pass the plural for irregular words ("1 reply", "2 replies"). */
export const plural = (n: number, word: string, many = `${word}s`) => (n === 1 ? word : many);
/** "3 clients" with the count in front. */
export const count = (n: number, word: string, many?: string) => `${n} ${plural(n, word, many)}`;

/** Plain text from AI Markdown, for things pasted into tools that don't render it (Google Business, ads). */
export function plainText(md: string) {
  return md
    .replace(/\r/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
