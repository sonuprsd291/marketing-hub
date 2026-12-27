/** Pure rules for the two-way link with Content Hub: what it may report, and how that reads here. */
export const HUB_KINDS = ["reel", "carousel", "picture", "story", "text", "video"] as const;
export type HubKind = (typeof HUB_KINDS)[number];
export const KIND_LABEL: Record<HubKind, string> = { reel: "Reel", carousel: "Carousel", picture: "Picture", story: "Story", text: "Text post", video: "Long video" };
export const HUB_STAGES = ["planned", "making", "check", "ready", "sent", "posted"] as const;
export type HubStage = (typeof HUB_STAGES)[number];
export const STAGE_LABEL: Record<HubStage, string> = { planned: "Planned", making: "Being made", check: "To check in Content Hub", ready: "Ready to send", sent: "Sent to this Hub", posted: "Posted" };

/** Content Hub runs on the person's own computer, so only an address there is ever shown as a link. */
export const hubLink = (v?: string | null) => (v && /^http:\/\/localhost:\d{2,5}\/go\/[rp]\d{1,9}$/.test(v) ? v : null);
/** YYYY-MM-DD for a day that exists, otherwise null. */
export function realDay(v?: string | null) {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}
/** The format of a social idea, as a kind Content Hub makes. */
export function kindOfFormat(format: string): HubKind {
  const f = format.toLowerCase();
  return /reel|video/.test(f) ? "reel" : /carousel/.test(f) ? "carousel" : /story|stories/.test(f) ? "story" : /text/.test(f) ? "text" : "picture";
}
/** What became of a request: waiting to be collected, the state of what is being made, or removed there. */
export function requestState(r: { status: "open" | "taken"; itemRef: string | null }, items: Map<string, { stage: HubStage }>) {
  if (r.status === "open") return "Waiting for Content Hub";
  const item = r.itemRef ? items.get(r.itemRef) : null;
  return item ? STAGE_LABEL[item.stage] : "Archived or deleted in Content Hub";
}
