/**
 * Code-level evidence floor for AI-generated opportunities: if an item argues
 * from click/impression figures and every figure is tiny (<10 clicks, <100
 * impressions), the change is noise and the item is dropped.
 */
const MIN_CLICKS = 10;
const MIN_IMPRESSIONS = 100;

function figures(text: string, word: "clicks" | "impressions"): number[] {
  const out: number[] = [];
  const re = new RegExp(`((?:\\d[\\d,]*(?:\\.\\d+)?\\s*(?:→|->|to|from|and|vs\\.?|,|/|-)?\\s*){1,3})${word}`, "gi");
  for (const m of text.matchAll(re)) {
    for (const n of m[1].matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.push(Number(n[0].replace(/,/g, "")));
  }
  return out;
}

export function belowEvidenceFloor(text: string): boolean {
  const clicks = figures(text, "clicks");
  const imps = figures(text, "impressions");
  if (!clicks.length && !imps.length) return false;
  const clicksSmall = clicks.every((n) => n < MIN_CLICKS);
  const impsSmall = imps.every((n) => n < MIN_IMPRESSIONS);
  return clicksSmall && impsSmall;
}
