/** The sentence around some words. Pure: no server imports. */
const SHORT = /(?:^|[\s(])(?:no|mr|mrs|ms|dr|st|vs|etc|approx|rs|e\.g|i\.e)\.$/i;
/** Where the sentence around text[at..end] starts and stops. A line break always ends it. */
export function sentenceAt(text: string, at: number, end: number): { from: number; to: number } {
  let from = 0, to = text.length;
  for (const m of text.matchAll(/\n|[.!?।]+["'”’)]*(?=\s|$)/g)) {
    const stop = m.index + m[0].length;
    if (m[0].startsWith(".") && SHORT.test(text.slice(Math.max(0, stop - 8), stop))) continue;
    if (stop <= at) from = stop; else if (m.index >= end - 1) { to = m[0] === "\n" ? m.index : stop; break; }
  }
  while (from < at && /\s/.test(text[from])) from++;
  return { from, to };
}
