/** The "Today" queue: everything that needs a person, ranked in one list. Pure (no server imports) so scripts/test-today.mjs can import it. */

export type TodayTone = "urgent" | "approve" | "work" | "review";
export type TodayItem = { key: string; tone: TodayTone; n: number; title: string; detail: string; href: string; action: string };

export type TodayInput = {
  /** "?client=…" or "" so links stay in the selected client's workspace. */
  q: string;
  alerts: number;
  failedPosts: number;
  myOverdue: number;
  teamOverdue: number;
  unassigned: number;
  website: number;
  adChanges: number;
  reports: number;
  social: number;
  seoIdeas: number;
  paidIdeas: number;
  /** Social post ideas (optional), separate from drafted posts waiting for approval (`social`). */
  socialIdeas?: number;
  /** Repeating work that missed 2+ scheduled days in a row: yours, and the team's (incl. yours). */
  myMissed?: number;
  teamMissed?: number;
  /** Active clients with no work planned this month (and the month name). */
  unplanned?: number;
  month?: string;
  /** Set when one client is selected: link straight to its Overview. */
  clientId?: string | null;
  /** Services offered to the selected client (null = all clients, show everything). */
  services?: { seo: boolean; paid: boolean; social: boolean } | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const join = (base: string, q: string, extra: string) => `${base}${q}${extra ? `${q ? "&" : "?"}${extra}` : ""}`;

/** Order: things that are broken, then late work, then approvals that block the team, then optional reviews. */
const ORDER: TodayTone[] = ["urgent", "work", "approve", "review"];

export function todayQueue(i: TodayInput): TodayItem[] {
  const s = i.services ?? { seo: true, paid: true, social: true };
  const items: (TodayItem | false)[] = [
    i.failedPosts > 0 && { key: "failed-posts", tone: "urgent", n: i.failedPosts, title: `${plural(i.failedPosts, "social post")} failed to publish`, detail: "Fix the post or reconnect the account, then publish again.", href: join("/social/calendar", i.q, ""), action: "Fix posts" },
    i.alerts > 0 && { key: "alerts", tone: "urgent", n: i.alerts, title: `${plural(i.alerts, "open alert")}`, detail: "Spend stopped, zero leads, cost spikes or traffic drops found in the daily check.", href: join("/alerts", i.q, ""), action: "Review alerts" },
    !!i.unplanned && { key: "unplanned", tone: "work", n: i.unplanned, title: i.clientId ? `${i.month ?? "This month"} isn't planned yet` : `${plural(i.unplanned, "client has", "clients have")} no plan for ${i.month ?? "this month"}`, detail: "Plan the month in one click from the services each client buys.", href: i.clientId ? `/clients/${i.clientId}` : "/dashboard#board-title", action: "Plan the month" },
    i.myOverdue > 0 && { key: "my-overdue", tone: "work", n: i.myOverdue, title: `${plural(i.myOverdue, "of your tasks is", "of your tasks are")} overdue`, detail: "Finish them or move the due date so the plan stays honest.", href: join("/tasks", i.q, "show=overdue&view=list"), action: "Open my tasks" },
    !!i.myMissed && { key: "my-missed", tone: "work", n: i.myMissed, title: `${plural(i.myMissed, "of your repeating tasks has", "of your repeating tasks have")} no log for 2+ days`, detail: "Log the days you worked (one link per item), or mark them skipped or blocked with a reason.", href: join("/tasks/daily", i.q, ""), action: "Log the days" },
    (i.teamMissed ?? 0) > (i.myMissed ?? 0) && { key: "team-missed", tone: "work", n: i.teamMissed! - (i.myMissed ?? 0), title: `${plural(i.teamMissed! - (i.myMissed ?? 0), "repeating task")} missed 2+ days in a row`, detail: "Nobody logged the daily work. Check in with the owner.", href: join("/tasks/daily", i.q, ""), action: "See daily logs" },
    i.teamOverdue > i.myOverdue && { key: "team-overdue", tone: "work", n: i.teamOverdue - i.myOverdue, title: `${plural(i.teamOverdue - i.myOverdue, "team task")} overdue`, detail: "Check in with the owner or reassign.", href: join("/tasks", i.q, "show=overdue&view=list"), action: "See overdue" },
    s.seo && i.website > 0 && { key: "website", tone: "approve", n: i.website, title: `${plural(i.website, "website change")} to approve`, detail: "SEO fixes, articles and page refreshes prepared for client sites.", href: join("/inbox", i.q, "tab=website"), action: "Review changes" },
    s.paid && i.adChanges > 0 && { key: "ad-changes", tone: "approve", n: i.adChanges, title: `${plural(i.adChanges, "ad account change")} to approve`, detail: "Budget, keyword and ad changes. Nothing goes live until you approve.", href: join("/inbox", i.q, "tab=paid-changes"), action: "Review changes" },
    i.reports > 0 && { key: "reports", tone: "approve", n: i.reports, title: `${plural(i.reports, "client report")} ready to send`, detail: "Check the summary, then send it to the client.", href: join("/reports", i.q, "status=draft"), action: "Check reports" },
    s.social && i.social > 0 && { key: "social", tone: "approve", n: i.social, title: `${plural(i.social, "social post")} to approve`, detail: "Drafted posts wait for your approval before they are scheduled.", href: join("/inbox", i.q, "tab=social"), action: "Review posts" },
    i.unassigned > 0 && { key: "unassigned", tone: "review", n: i.unassigned, title: `${plural(i.unassigned, "open task")} without an owner`, detail: "Give each one a person so it gets done.", href: join("/tasks", i.q, "who=none&view=list"), action: "Assign" },
    s.seo && i.seoIdeas > 0 && { key: "seo-ideas", tone: "review", n: i.seoIdeas, title: `${plural(i.seoIdeas, "SEO idea")} to review`, detail: "Opportunities found in Search Console. Keep the good ones.", href: join("/inbox", i.q, "tab=seo-ideas"), action: "Review ideas" },
    s.social && !!i.socialIdeas && { key: "social-ideas", tone: "review", n: i.socialIdeas, title: `${plural(i.socialIdeas, "social post idea")} to review`, detail: "Post ideas from your data. Turn the good ones into drafts.", href: join("/inbox", i.q, "tab=social"), action: "Review ideas" },
    s.paid && i.paidIdeas > 0 && { key: "paid-ideas", tone: "review", n: i.paidIdeas, title: `${plural(i.paidIdeas, "paid ads idea")} to review`, detail: "Budget, targeting and creative ideas from your ad data.", href: join("/inbox", i.q, "tab=paid-ideas"), action: "Review ideas" },
  ];
  return items.filter((x): x is TodayItem => !!x).sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone));
}

/** One sentence for the top of the page. */
export function todaySummary(items: TodayItem[]) {
  if (!items.length) return "All clear. Nothing needs you right now.";
  const urgent = items.filter((x) => x.tone === "urgent").length;
  const blocking = items.filter((x) => x.tone === "approve" || x.tone === "work").length;
  const parts = [urgent && `${urgent} urgent`, blocking && `${blocking} waiting on you`, items.length - urgent - blocking && `${items.length - urgent - blocking} to review when you can`].filter(Boolean);
  return `${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase());
}

/** "Good morning" etc. for an IST hour. */
export const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");
