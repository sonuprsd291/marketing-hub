/**
 * Which clicks and views in Google's Shopping report belong to which product on its product list. Capitals in an item ID don't count, in case the two write them
 * differently. What the report doesn't say is unknown (null): a 0 would pass as a product nobody saw.
 * Pure: no server imports, so scripts/test-merchant-views.mjs can load it.
 */
export type Views = { clicks: number; impressions: number };

/** Every way an id is written, by the id without its capitals. */
function spellings(ids: Iterable<string>) {
  const out = new Map<string, Set<string>>();
  for (const id of ids) { const k = id.toLowerCase(); out.set(k, (out.get(k) ?? new Set()).add(id)); }
  return out;
}

/**
 * The views of each product on the list. Without a row in the report it has none, as long as another product has one. `seen`: the account itself had clicks or views
 * in these days. Products whose ids differ only in capitals each have their own rows if the report keeps capitals; a row in lower case can be for any of them.
 */
export function viewsPerProduct(ids: string[], report: Map<string, Views>, seen = false): Map<string, Views | null> {
  const views = new Map([...report].filter(([, v]) => v.clicks > 0 || v.impressions > 0)), list = spellings(ids), rows = spellings(views.keys());
  const noMatch = (seen || views.size > 0) && ![...list.keys()].some((k) => rows.has(k));
  return new Map(ids.map((id) => {
    const k = id.toLowerCase(), same = list.get(k)!, found = [...(rows.get(k) ?? [])], alone = same.size === 1;
    const clear = alone || !found.length || (found.every((x) => same.has(x)) && found.some((x) => x !== k));
    if (noMatch || !clear) return [id, null];
    return [id, found.filter((x) => alone || x === id).map((x) => views.get(x)!).reduce((s, v) => ({ clicks: s.clicks + v.clicks, impressions: s.impressions + v.impressions }), { clicks: 0, impressions: 0 })];
  }));
}

/** Why clicks and views are unknown, from those stored for the products on the list. Null when each one's are known. */
export function unknownViews(clicks: (number | null)[]): string | null {
  if (clicks.every((n) => n === null)) return "Shopping clicks and views per product are unknown: Google's report and its product list have no item ID in common.";
  return clicks.includes(null) ? "Shopping clicks and views are unknown for items whose IDs differ only in capital letters: Google's report doesn't say which one it means." : null;
}
