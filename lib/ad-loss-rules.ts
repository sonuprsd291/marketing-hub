/**
 * A shop whose ads sell for less than they cost. Judged on the ad platform's own sales figure, the kindest one there is:
 * under 1 back for every 1 spent is a loss whatever the margin. Pure (no server imports) so scripts/test-ad-loss.mjs can import it.
 */
export const LOSS_DAYS = 28;
/** Spend needed before it is judged: this many times the client's "spend without a result" limit. */
export const LOSS_MIN_SPEND = 10;
export type AdSales = { spend: number; purchases: number; purchaseRevenue: number };
export type LossVerdict = "loss" | "ok" | "unknown";

/** "unknown" = too little spend, or purchases without a value, which is a tracking gap and not a loss. */
export function adLoss(t: AdSales, minimum: number): LossVerdict {
  if (t.spend < minimum || (t.purchases > 0 && !(t.purchaseRevenue > 0))) return "unknown";
  return t.purchaseRevenue < t.spend ? "loss" : "ok";
}
/** The campaign losing the most this week, when one stands out: at least a tenth of the week's spend. */
export function worstCampaign<T extends AdSales & { name: string }>(list: T[]): T | null {
  const all = list.reduce((n, x) => n + x.spend, 0);
  return list.filter((x) => x.spend >= all * 0.1 && x.spend > 0 && x.spend > x.purchaseRevenue).sort((a, b) => (b.spend - b.purchaseRevenue) - (a.spend - a.purchaseRevenue))[0] ?? null;
}
export type LossAlert = { type: "meta_losing_money" | "gads_losing_money"; severity: "critical"; message: string };
export function lossAlert(platform: "meta" | "google_ads", t: AdSales, worst: (AdSales & { name: string }) | null, money: (n: number) => string): LossAlert {
  const label = platform === "meta" ? "Meta Ads" : "Google Ads";
  const alert = (message: string): LossAlert => platform === "meta" ? { type: "meta_losing_money", severity: "critical", message } : { type: "gads_losing_money", severity: "critical", message };
  // No sale at all is more often broken tracking or a broken checkout than a weak offer, so that comes first.
  if (!t.purchases) return alert(`${label} spent ${money(t.spend)} in the last ${LOSS_DAYS} days without one recorded sale. Make a test order: check that the checkout works and that the purchase is counted.${worst ? ` The most was spent on “${worst.name}”: ${money(worst.spend)} in the last 7 days.` : ""}`);
  const sold = `${label} spent ${money(t.spend)} and sold ${money(t.purchaseRevenue)}, by its own count: ${money(t.purchaseRevenue / t.spend)} back for every ${money(1)}, before product and courier costs.`;
  const message = `Ads cost more than they sold in the last ${LOSS_DAYS} days. ${sold}${worst ? ` Look first at “${worst.name}”: ${money(worst.spend)} spent and ${money(worst.purchaseRevenue)} sold in the last 7 days.` : ""} Lower the budget or fix the offer before spending more.`;
  return alert(message);
}
