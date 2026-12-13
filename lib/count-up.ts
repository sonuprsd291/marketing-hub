/**
 * Count-up for key figures ("₹50,434", "1.85x", "12.6%"): split a figure into its numbers and the
 * text around them, then write the figure at any point of the animation in the same format
 * (decimals, Indian or western digit grouping). Pure, so scripts/test-count-up.mjs can check it.
 */
export type Part = { text: string } | { value: number; decimals: number; grouping: "none" | "in" | "en" };

export function splitFigure(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const raw = m[0], i = m.index!;
    if (i > last) parts.push({ text: text.slice(last, i) });
    const [int, dec = ""] = raw.split(".");
    const digits = int.replace(/,/g, "");
    const grouping = !int.includes(",") ? "none" : /^\d{1,2}(,\d{2})+,\d{3}$/.test(int) ? "in" : "en";
    parts.push({ value: Number(`${digits}${dec ? `.${dec}` : ""}`), decimals: dec.length, grouping });
    last = i + raw.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

function group(int: string, style: "in" | "en") {
  if (style === "en") return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const head = int.slice(0, -3), tail = int.slice(-3);
  return head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${tail}` : tail;
}

/** The figure at progress t (0 → 1). At t = 1 it is exactly the original text. */
export function figureAt(parts: Part[], t: number): string {
  return parts.map((p) => {
    if ("text" in p) return p.text;
    const v = t >= 1 ? p.value : p.value * t;
    const fixed = v.toFixed(p.decimals);
    const [int, dec] = fixed.split(".");
    const grouped = p.grouping === "none" ? int : group(int, p.grouping);
    return dec !== undefined ? `${grouped}.${dec}` : grouped;
  }).join("");
}

/** Whether a figure is worth animating: it has a number, and it is short enough to be a figure. */
export const countable = (text: string) => text.length <= 24 && /\d/.test(text) && !/\d{1,2}[:/]\d{1,2}/.test(text);

export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
