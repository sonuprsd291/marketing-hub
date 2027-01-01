/** The "Today" list: everything that needs a person, across every client, ranked in one list. Pure (no server imports) so scripts/test-today.mjs can import it. */

export type TodayTone = "urgent" | "approve" | "work" | "review";
export type TodayKind =
  | "critical-alerts" | "sync" | "failed-posts" | "alerts"
  | "my-overdue" | "team-overdue"
  | "ad-changes" | "website" | "social" | "reviews" | "profile" | "reports"
  | "unassigned" | "ideas";
export type TodayItem = {
  key: string; kind: TodayKind; tone: TodayTone; n: number;
  /** The client it is about (null = the agency / several clients). Shown as a label when the list covers every client. */
  clientId: string | null; client: string | null;
  title: string; detail: string; href: string; action: string;
};

/** A count for one client (clientId null = agency-internal work). */
export type ClientCount = { clientId: string | null; n: number };
export type AlertCount = ClientCount & { critical: number; latest?: string | null };
export type OverdueCount = ClientCount & { mine: number };
/** anchor: the Client setup section where the connection is fixed. */
export type BrokenSync = { clientId: string; sources: string[]; anchor?: "channels" | "site-connections" | "lead-sources" };
export type ApprovalKind = "ad-changes" | "website" | "social" | "reviews" | "profile" | "reports";

export type TodayInput = {
  /** Client names by id. */
  names: Record<string, string>;
  /** One client selected: its items only, and no client label on each line. */
  clientId?: string | null;
  /** Services offered to the selected client (null = all clients, show everything). */
  services?: { seo: boolean; paid: boolean; social: boolean } | null;
  syncs?: BrokenSync[];
  alerts?: AlertCount[];
  failedPosts?: ClientCount[];
  overdue?: OverdueCount[];
  approvals?: Partial<Record<ApprovalKind, ClientCount[]>>;
  unassigned?: number;
  ideas?: number;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const withClient = (path: string, id: string | null, extra = "") => {
  const q = new URLSearchParams();
  if (id) q.set("client", id);
  for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
  const [base, hash] = path.split("#");
  return `${base}${q.size ? `?${q}` : ""}${hash ? `#${hash}` : ""}`;
};

/** How much each kind matters. Money and broken data first, then late work, then approvals that block the team, then optional reviews. */
export const WEIGHT: Record<TodayKind, number> = {
  "critical-alerts": 100, sync: 90, "failed-posts": 80, alerts: 70,
  "my-overdue": 60, "team-overdue": 55,
  "ad-changes": 48, website: 46, social: 44, reviews: 42, profile: 41, reports: 40,
  unassigned: 20, ideas: 10,
};
export const toneOf = (k: TodayKind): TodayTone => WEIGHT[k] >= 70 ? "urgent" : WEIGHT[k] >= 50 ? "work" : WEIGHT[k] >= 40 ? "approve" : "review";

const APPROVAL: Record<ApprovalKind, { one: string; many?: string; verb?: string; detail: string; path: string; query?: string; action: string; service?: "seo" | "paid" | "social" }> = {
  "ad-changes": { one: "ad change", detail: "Budget, keyword and ad changes. Nothing goes live until you approve.", path: "/inbox", query: "tab=paid-changes", action: "Review changes", service: "paid" },
  website: { one: "website change", detail: "SEO fixes, articles and page refreshes for the website.", path: "/inbox", query: "tab=website", action: "Review changes", service: "seo" },
  social: { one: "social post", detail: "Drafted posts wait for approval before they are scheduled.", path: "/inbox", query: "tab=social", action: "Review posts", service: "social" },
  reviews: { one: "review reply", many: "review replies", detail: "Replies to Google reviews. Posted only after you approve.", path: "/local#gbp-reviews", query: "part=reviews", action: "Review replies", service: "seo" },
  profile: { one: "Google profile edit", detail: "Profile edits, posts or photos. Sent to Google only after you approve.", path: "/inbox", query: "tab=profile", action: "Review edits", service: "seo" },
  reports: { one: "client report", verb: "ready to send", detail: "Check the summary, then send it to the client.", path: "/reports", action: "Review and send" },
};

export function todayQueue(i: TodayInput): TodayItem[] {
  const s = i.services ?? { seo: true, paid: true, social: true };
  const only = i.clientId ?? null;
  const inScope = (id: string | null) => !only || id === only;
  const name = (id: string | null) => (id ? i.names[id] ?? "Unknown client" : "Agency");
  const out: TodayItem[] = [];
  const push = (kind: TodayKind, clientId: string | null, n: number, title: string, detail: string, href: string, action: string, label?: string) => {
    if (n <= 0 || !inScope(clientId)) return;
    out.push({ key: `${kind}:${clientId ?? "agency"}`, kind, tone: toneOf(kind), n, clientId, client: only ? null : label ?? name(clientId), title, detail, href, action });
  };

  for (const a of i.alerts ?? []) {
    if (a.critical > 0) push("critical-alerts", a.clientId, a.critical, `${plural(a.critical, "critical alert")}`, a.latest || "Spend stopped, zero leads or a big drop found in the daily check.", withClient("/dashboard", a.clientId, "tab=alerts"), "See alerts");
    const rest = a.n - a.critical;
    if (rest > 0) push("alerts", a.clientId, rest, `${plural(rest, "open alert")}`, (!a.critical && a.latest) || "Cost spikes, low CTR or traffic drops.", withClient("/dashboard", a.clientId, "tab=alerts"), "See alerts");
  }
  for (const b of i.syncs ?? []) {
    if (!b.sources.length) continue;
    push("sync", b.clientId, b.sources.length, `Data stopped syncing: ${b.sources.join(", ")}`, "Reports, alerts and AI drafts use old numbers until it is fixed. Reconnect or check the account link.", `/clients/${b.clientId}/edit#${b.anchor ?? "channels"}`, "Fix connection");
  }
  if (s.social) for (const f of i.failedPosts ?? []) push("failed-posts", f.clientId, f.n, `${plural(f.n, "social post")} failed to publish`, "Fix the post or reconnect the account, then publish again.", withClient("/social/calendar", f.clientId), "Fix posts");
  for (const o of i.overdue ?? []) {
    push("my-overdue", o.clientId, o.mine, `${plural(o.mine, "of your tasks is", "of your tasks are")} overdue`, "Finish them or move the due date so the plan stays honest.", withClient("/tasks", o.clientId, "show=overdue&who=me&view=list"), "Open my tasks");
    push("team-overdue", o.clientId, o.n - o.mine, `${plural(o.n - o.mine, "team task")} overdue`, "Check in with the owner or reassign.", withClient("/tasks", o.clientId, "show=overdue&view=list"), "See overdue");
  }
  for (const [kind, rows] of Object.entries(i.approvals ?? {}) as [ApprovalKind, ClientCount[]][]) {
    const a = APPROVAL[kind];
    if (a.service && !s[a.service]) continue;
    for (const r of rows) push(kind, r.clientId, r.n, `${plural(r.n, a.one, a.many)} ${a.verb ?? "to approve"}`, a.detail, withClient(a.path, r.clientId, a.query ?? ""), a.action);
  }
  if (!only) {
    push("unassigned", null, i.unassigned ?? 0, `${plural(i.unassigned ?? 0, "open task")} without an owner`, "Give each one a person so it gets done.", "/tasks?who=none&view=list", "Assign", "All clients");
    push("ideas", null, i.ideas ?? 0, `${plural(i.ideas ?? 0, "idea")} to review`, "Optional suggestions from your data. Nothing is blocked by them.", "/ideas", "Open ideas", "All clients");
  } else {
    // One client: unassigned and ideas are still worth a look, scoped to it.
    if (i.unassigned) out.push({ key: "unassigned:one", kind: "unassigned", tone: "review", n: i.unassigned, clientId: only, client: null, title: `${plural(i.unassigned, "open task")} without an owner`, detail: "Give each one a person so it gets done.", href: withClient("/tasks", only, "who=none&view=list"), action: "Assign" });
    if (i.ideas) out.push({ key: "ideas:one", kind: "ideas", tone: "review", n: i.ideas, clientId: only, client: null, title: `${plural(i.ideas, "idea")} to review`, detail: "Optional suggestions from this client's data.", href: withClient("/ideas", only), action: "Open ideas" });
  }
  return rankToday(out);
}

/** Most important first; within a kind, the bigger pile first, then by client name so the order is stable. */
export function rankToday(items: TodayItem[]): TodayItem[] {
  return [...items].sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind] || b.n - a.n || (a.client ?? "").localeCompare(b.client ?? ""));
}

/** One sentence for the top of the page. */
export function todaySummary(items: TodayItem[]) {
  if (!items.length) return "All clear. Nothing needs you right now.";
  const [fix, approve, late] = (["urgent", "approve", "work"] as const).map((t) => items.reduce((n, x) => n + (x.tone === t ? x.n : 0), 0));
  const parts = [fix && `${plural(fix, "thing")} to fix`, approve && `${approve} to approve`, late && `${plural(late, "late task")}`].filter(Boolean) as string[];
  if (!parts.length) return "Nothing urgent. A few things to look at when you can.";
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.`;
}

export type TodayTile = { key: "fix" | "approve" | "late" | "review"; label: string; n: number; text: string; href: string };
/** The four counts on Home. Each opens the page where that work is done; the lines behind them stay off Home. */
export function todayTiles(items: TodayItem[], clientId: string | null = null): TodayTile[] {
  const of = (tone: TodayTone) => items.filter((x) => x.tone === tone);
  const tile = (key: TodayTile["key"], tone: TodayTone, label: string, none: string, many: string, href: string): TodayTile => {
    const rows = of(tone), n = rows.reduce((a, x) => a + x.n, 0), ids = new Set(rows.map((x) => x.clientId).filter(Boolean)).size;
    return { key, label, n, text: !n ? none : !clientId && ids > 0 ? `${many} · ${plural(ids, "client")}` : many, href };
  };
  return [
    tile("fix", "urgent", "To fix", "Nothing is broken", "Alerts and broken connections", withClient("/dashboard", clientId, "show=fix")),
    tile("approve", "approve", "To approve", "Nothing is waiting", "Drafts waiting for a yes", withClient("/inbox", clientId)),
    tile("late", "work", "Late tasks", "Everything is on time", "Past their due date", withClient("/tasks", clientId, "show=overdue&view=list")),
    tile("review", "review", "When you can", "Nothing to look at", "Ideas and unassigned tasks", withClient("/dashboard", clientId, "show=review")),
  ];
}

/** [now, before], undefined where that period has no data. */
type Pair = [number | undefined, number | undefined];
export type WatchInput = { id: string; name: string; result: string; results: Pair; clicks: Pair };
export type WatchCard = { id: string; name: string; label: string; drop: number; now: number; before: number };
/** The few clients whose results or Google clicks fell the most. Small numbers swing on their own, so they never count, and a period without data is not a fall. Clicks need a bigger fall: Google's last days arrive late. */
export function clientsToWatch(rows: WatchInput[], limit = 3): WatchCard[] {
  const fall = (label: string, [now, before = 0]: Pair, min: number, least: number) => now !== undefined && before >= min && (before - now) / before >= least ? { label, drop: Math.round((before - now) / before * 100), now, before } : null;
  return rows.flatMap((r) => {
    const w = fall(r.result, r.results, 20, .15) ?? fall("Google clicks", r.clicks, 100, .25);
    return w ? [{ id: r.id, name: r.name, ...w }] : [];
  }).sort((x, y) => y.drop - x.drop || x.name.localeCompare(y.name)).slice(0, limit);
}

/** "Good morning" etc. for an IST hour. */
export const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
