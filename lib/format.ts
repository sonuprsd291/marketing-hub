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

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export const safeDiv = (a: number, b: number) => (b ? a / b : 0);
