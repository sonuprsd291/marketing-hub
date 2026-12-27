import "server-only";
import { and, desc, eq, ne } from "drizzle-orm";
import { db, adChanges, type AdChange, type Client } from "./db";
import { getLink } from "./client-integrations";
import { merchantHubFeed, merchantLinkFeed, merchantOffer, merchantSetTitle } from "./integrations/google-merchant";
import { lastSent, offerKey, MAX_OFFERS, TITLE_MAX, type SentTitle, type TitleChange } from "./product-growth-math";

/*
 * Applies approved Shopping titles. They go into the Hub's own supplemental feed, so the store and its feed stay untouched
 * and taking a title out brings the store's title back.
 */

type SentItem = SentTitle & Pick<TitleChange, "offerId" | "language" | "feedLabel">;
const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

async function accountOf(c: Client) {
  const id = (await getLink(c.id, "merchant"))?.config.accountId;
  if (!id || !/^\d+$/.test(id)) throw new Error("Merchant Center is not linked for this client any more.");
  return id;
}
/** Live title changes for the client, newest first. */
const liveChanges = (clientId: string, except: string) => db.select({ appliedAt: adChanges.appliedAt, applied: adChanges.applied }).from(adChanges)
  .where(and(eq(adChanges.clientId, clientId), eq(adChanges.action, "shopping_title"), eq(adChanges.status, "live"), ne(adChanges.id, except))).orderBy(desc(adChanges.appliedAt));
const itemsOf = (applied: Record<string, unknown>) => (applied.items as SentItem[] | undefined) ?? [];

export async function applyShoppingTitles(ch: AdChange, c: Client): Promise<Record<string, unknown>> {
  const items = (ch.target.items as TitleChange[] | undefined) ?? [];
  if (!items.length || items.length > MAX_OFFERS || items.some((i) => !i.offerId || !i.after || i.after.length > TITLE_MAX)) throw new Error("This change has no usable titles.");
  const account = await accountOf(c);
  if (ch.target.account !== account) throw new Error("Another Merchant Center account is linked now. Check the products again.");
  const feeds = new Set<string>();
  for (const i of items) {
    const now = await merchantOffer(account, i);
    if (!same(now.title, i.before)) throw new Error(`Not changed: the title of “${i.before.slice(0, 80)}” is different in Merchant Center now. Check the products again.`);
    feeds.add(now.dataSource);
  }
  const hub = await merchantHubFeed(account), earlier = (await liveChanges(c.id, ch.id)).map((x) => ({ items: itemsOf(x.applied) }));
  for (const f of feeds) await merchantLinkFeed(account, f, hub);
  const done: SentItem[] = [];
  try {
    for (const i of items) {
      const k = offerKey(i);
      // Noted before sending: if the call fails halfway, this title is put back too.
      done.push({ key: k, offerId: i.offerId, language: i.language, feedLabel: i.feedLabel, title: i.after, previous: lastSent(earlier, k) });
      await merchantSetTitle(account, hub, i, i.after);
    }
  } catch (e) {
    const back = await Promise.allSettled(done.map((d) => merchantSetTitle(account, hub, d, d.previous))), stuck = back.filter((r) => r.status === "rejected").length;
    throw new Error(`${stuck ? `${stuck} title${stuck === 1 ? "" : "s"} may still be changed; check Merchant Center. ` : "Nothing was changed. "}${e instanceof Error ? e.message : "Google refused the title."}`);
  }
  return { account, feed: hub, items: done };
}

export async function undoShoppingTitles(ch: AdChange, c: Client) {
  const items = itemsOf(ch.applied), account = String(ch.applied.account ?? "");
  if (!/^\d+$/.test(account)) throw new Error("The Merchant Center account is not known.");
  const newer = (await liveChanges(c.id, ch.id)).filter((x) => x.appliedAt && ch.appliedAt && x.appliedAt > ch.appliedAt).flatMap((x) => itemsOf(x.applied).map((i) => i.key));
  if (items.some((i) => newer.includes(i.key))) throw new Error("A newer title is live for this product. Undo that one first.");
  for (const i of items) await merchantSetTitle(account, String(ch.applied.feed), i, i.previous);
}
