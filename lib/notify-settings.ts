import "server-only";
import { db, notifyEvents } from "./db";
import { getSetting, setSetting } from "./settings";
import { parseEmailSwitches, type NotifyEmail } from "./notify-rules";

const KEY = "email_notifications";
export const getEmailSwitches = async () => parseEmailSwitches(await getSetting(KEY));
export const saveEmailSwitch = async (id: NotifyEmail, on: boolean) => setSetting(KEY, JSON.stringify({ ...(await getEmailSwitches()), [id]: on }));
/** Whether the agency still wants this email (Settings → Notifications). */
export const emailWanted = async (id: NotifyEmail) => (await getEmailSwitches())[id] !== false;

/** A sync saw something new. A failure here must never fail the sync. */
export async function noteNew(clientId: string, kind: "lead" | "review", n: number) {
  if (n > 0) await db.insert(notifyEvents).values({ clientId, kind, n }).catch(() => {});
}
/** Older items that only just reached the Hub (a first sync, a backfill) are not news. */
export const isRecent = (at: Date) => Date.now() - at.getTime() < 3 * 86400000;
