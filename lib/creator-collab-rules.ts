/* Creator collaborations: stages, what to do next, and when a creator may be messaged. Pure (no server imports). */

export const COLLAB_STAGES = ["shortlisted", "contacted", "talking", "agreed", "review", "live", "ad", "done", "declined"] as const;
export type CollabStage = (typeof COLLAB_STAGES)[number];
export const STAGE_LABEL: Record<CollabStage, string> = {
  shortlisted: "Shortlisted", contacted: "Contacted", talking: "Talking", agreed: "Agreed", review: "Reel to check", live: "Live", ad: "Running as ad", done: "Done", declined: "Declined",
};
export const AD_PERMISSIONS = ["none", "requested", "granted"] as const;
export type AdPermission = (typeof AD_PERMISSIONS)[number];
export const MESSAGE_STATUS = ["draft", "sending", "sent", "failed", "unsure", "rejected"] as const;
export type MessageStatus = (typeof MESSAGE_STATUS)[number];
/** Still needs a person. "sending" is included: a send cut off half way stays there. */
export const OPEN_MESSAGES: MessageStatus[] = ["draft", "sending", "failed", "unsure"];

/** Meta: 2 messages per creator in 30 days until they reply. */
export const MAX_BEFORE_REPLY = 2;
export const FOLLOW_UP_DAYS = 4;
/** Agreed stages count in the month's plan and cost. */
export const COMMITTED: CollabStage[] = ["agreed", "review", "live", "ad", "done"];
const REPLIED: CollabStage[] = ["talking", ...COMMITTED];

export type CollabFacts = { stage: CollabStage; fee: number | null; reelDate: string | null; draftUrl: string | null; postUrl: string | null; adPermission: AdPermission; paid: boolean };
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** The next step for one creator, or null when nothing is waiting. `late` = should already have happened. */
export function nextStep(c: CollabFacts, m: { waiting: number; sent30: number; lastSent: string | null }, today: string): { text: string; late: boolean } | null {
  const step = (text: string, late = false) => ({ text, late });
  if (c.stage === "declined") return null;
  if (m.waiting) return step("Approve the message");
  if (c.stage === "shortlisted") return step("Write the first message");
  if (c.stage === "contacted") {
    const wait = m.lastSent ? days(m.lastSent, today) : FOLLOW_UP_DAYS;
    if (wait < FOLLOW_UP_DAYS) return step("Wait for a reply");
    return m.sent30 >= MAX_BEFORE_REPLY ? step("No reply after two messages: close, or try again next month") : step("Send one follow-up", true);
  }
  if (c.stage === "talking") return step("Agree the fee, what they make and the reel date");
  if (c.stage === "agreed") {
    if (!c.reelDate) return step("Set the reel date");
    if (c.draftUrl) return step("Check the reel");
    return c.reelDate <= today ? step("Reel is late: ask the creator", true) : step(`Reel due ${c.reelDate}`);
  }
  if (c.stage === "review") return step("Check the reel, then let the creator post it");
  if (c.stage === "live") {
    if (!c.postUrl) return step("Add the reel link");
    if (c.adPermission === "none") return step("Ask for partnership ad permission");
    return c.adPermission === "requested" ? step("Waiting for the creator to allow the ad") : step("Create the partnership ad (paused)");
  }
  return !c.paid && (c.fee ?? 0) > 0 ? step("Pay the creator") : c.stage === "ad" ? step("Check the ad's results") : null;
}

/** Why a creator may not be messaged now, or null when it is fine. */
export function messageBlock(stage: CollabStage, sent30: number): string | null {
  if (stage === "declined") return "This creator declined. Move them to another stage first.";
  if (!REPLIED.includes(stage) && sent30 >= MAX_BEFORE_REPLY) return "Two messages went out in the last 30 days without a reply. Meta allows no more until they reply (then move them to Talking).";
  return null;
}
/** After a message goes out a shortlisted creator counts as contacted; later stages stay. */
export const stageAfterSend = (s: CollabStage): CollabStage => (s === "shortlisted" ? "contacted" : s);

/** Month totals for the plan. */
export function monthPlan(rows: { stage: CollabStage; fee: number | null; paid: boolean; reelDate: string | null }[]) {
  const agreed = rows.filter((r) => COMMITTED.includes(r.stage)), sum = (l: typeof rows) => l.reduce((n, r) => n + (r.fee ?? 0), 0);
  return {
    creators: rows.length, byStage: Object.fromEntries(COLLAB_STAGES.map((s) => [s, rows.filter((r) => r.stage === s).length]).filter(([, n]) => n)) as Partial<Record<CollabStage, number>>,
    reelsAgreed: agreed.length, reelsLive: rows.filter((r) => ["live", "ad", "done"].includes(r.stage)).length, agreedFees: sum(agreed), stillToPay: sum(agreed.filter((r) => !r.paid)), withoutFee: agreed.filter((r) => r.fee === null).length,
  };
}

export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
export const isHttp = (s: string) => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };

/** Plain words for a failed send. sure = Meta said no, so nothing went out. */
export function sendProblem(code: number | undefined, subcode: number | undefined, message: string): string {
  if (subcode === 2207092) return "This creator hasn't joined Instagram's creator marketplace. Message them by hand or by email.";
  if (subcode === 2207093) return "This creator has more than 250,000 followers, so Meta doesn't allow this message. Contact them or their manager by email.";
  if (subcode === 2207094) return "This brand has contacted 250 creators in the last 24 hours. Try again tomorrow.";
  if (subcode === 2207095) return "Meta's limit of 2 messages in 30 days to this creator is used up.";
  if (subcode === 2207096) return "This creator got messages from too many brands today. Try again tomorrow.";
  if (code === 10 || code === 200) return "Meta hasn't allowed the agency's app to message this creator. Until Meta approves the app, only test accounts work. Copy the message and send it by hand, then mark it as sent.";
  if (code === 190) return "The creator login has expired or was revoked. Paste a new one in Settings → Connections → Creator login.";
  return `Meta refused the message: ${message.slice(0, 200)}`;
}
