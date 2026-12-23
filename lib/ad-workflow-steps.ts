/**
 * The agency's ads SOP: seven steps in the order the work happens. It guides, it never blocks: any item can be ticked or marked not needed, in any order.
 * Set up is done once. Plan, Create, Launch and Review start again every month, Check and Improve every Monday (India time).
 * The Hub ticks what it can see; a person ticks the rest. Pure (no server imports) so scripts/test-ad-workflow.mjs can import it.
 */
import { monday } from "./editorial-policy";
import { money, num } from "./format";

export type AdStepKey = "setup" | "plan" | "create" | "launch" | "check" | "improve" | "review";
export type Repeat = "once" | "month" | "week";
export const REPEAT_LABEL: Record<Repeat, string> = { once: "Once", month: "Every month", week: "Every week" };
export type AdItem = { key: string; /** As a job to do. */ act: string; /** As something done. */ label: string; href: string; go: string; /** How to do it, shown while it is open. */ how: string; only?: "meta" | "google" };
export type AdStep = { key: AdStepKey; n: number; title: string; output: string; repeat: Repeat; items: AdItem[] };

/** `{id}` becomes the client's id; every other link gets ?client=. */
const setup = (section: string) => `/clients/{id}/edit#${section}`;
export const AD_STEPS: AdStep[] = [
  { key: "setup", n: 1, title: "Set up", repeat: "once", output: "Accounts connected, results counted, budget and goal agreed", items: [
    { key: "account", act: "Connect the ad accounts", label: "Ad accounts connected", href: setup("channels"), go: "Connect account", how: "Link the client's Meta and Google ad accounts." },
    { key: "tracking", act: "Get leads or sales counted", label: "Leads or sales are being counted", href: "/ads", go: "See results", how: "The Hub checks this once ads have spent money." },
    { key: "tested", act: "Test the pixel, conversions and lead forms", label: "Pixel, conversions and lead forms tested", href: "/ads", go: "See results", how: "Send one test lead or order and check it shows in the ad account." },
    { key: "budget", act: "Set the monthly budget", label: "Monthly budget set", href: setup("automation"), go: "Set budget", how: "Needed for spend pace and budget alerts." },
    { key: "goal", act: "Set the goal cost", label: "Goal cost set", href: "/ads/standards", go: "Set goal", how: "Use the standard, or type what the client can afford per lead or sale." },
    { key: "profile", act: "Fill in the business profile", label: "Business profile filled in", href: setup("ai-profile"), go: "Fill profile", how: "Ad copy and ideas use only these facts." },
  ] },
  { key: "plan", n: 2, title: "Plan", repeat: "month", output: "Offer, audience, budget split and tasks for the month", items: [
    { key: "offer", act: "Agree the offer and audience", label: "Offer and audience agreed", href: "/ads/opportunities", go: "See ad ideas", how: "Pick one main offer and who it is for. Ad ideas can help." },
    { key: "split", act: "Split the budget across campaigns", label: "Budget split across campaigns", href: "/ads", go: "See spend", how: "Decide how much goes to proven campaigns and how much to tests." },
    { key: "tasks", act: "Plan this month's ad tasks", label: "This month's ad tasks planned", href: "/tasks", go: "Plan tasks", how: "Add the monthly ads template, or your own tasks." },
  ] },
  { key: "create", n: 3, title: "Create", repeat: "month", output: "New copy and creatives, approved by the client", items: [
    { key: "copy", act: "Write new ad copy", label: "New ad copy written", href: "/ads/ad-copy", go: "Write ads", how: "Write a few different angles, not small word changes." },
    { key: "creatives", act: "Make new images or videos", label: "New images or videos made", href: "/tasks", go: "Open tasks", how: "Make at least one new idea to test against the current best ad.", only: "meta" },
    { key: "approved", act: "Get the client's approval", label: "Client approved the ads", href: "/ads/ad-copy", go: "Open ad copy", how: "Get a yes on copy and creatives before launch." },
  ] },
  { key: "launch", n: 4, title: "Launch", repeat: "month", output: "Ads live, named clearly and delivering", items: [
    { key: "built", act: "Build the new ads in the ad account", label: "New ads built in the ad account", href: "/ads", go: "Ads overview", how: "Build them in Ads Manager or Google Ads. Use clear campaign, ad set and ad names, and check every link." },
    { key: "live", act: "Get ads delivering", label: "Ads are delivering", href: "/ads", go: "See spend", how: "The Hub checks spend in the last 3 days." },
    { key: "first_days", act: "Check the first 3 days", label: "First 3 days checked", href: "/ads/meta", go: "See ads", how: "Look for rejected ads, no spend, or clicks without results. Avoid other edits while ads settle." },
  ] },
  { key: "check", n: 5, title: "Check", repeat: "week", output: "Problems found early: money, cost and alerts", items: [
    { key: "data", act: "Bring ad data up to date", label: "Ad data is up to date", href: "/clients/{id}", go: "Open client", how: "Sync the client, or reconnect the account." },
    { key: "pace", act: "Bring spend back to budget", label: "Spend is on budget", href: "/ads", go: "See spend", how: "Compare this month's spend with the budget." },
    { key: "cost", act: "Bring the cost per result down", label: "Cost per result is within the limit", href: "/ads/meta", go: "See ads", how: "Find the ad sets and ads that cost the most per result." },
    { key: "alerts", act: "Handle ad alerts", label: "Ad alerts handled", href: "/alerts", go: "Open alerts", how: "Fix or resolve each ad alert." },
    { key: "ads", act: "Look at the best and weakest ads", label: "Best and weakest ads looked at", href: "/ads/meta", go: "See ads", how: "Open the Ads tab. Note what the best ad does differently.", only: "meta" },
  ] },
  { key: "improve", n: 6, title: "Improve", repeat: "week", output: "Weak ads stopped, winners funded, one test running", items: [
    { key: "changes", act: "Decide on waiting ad changes", label: "Ad changes approved or rejected", href: "/ads/changes", go: "Review changes", how: "Say yes or no to each drafted change." },
    { key: "ideas", act: "Review new ad findings", label: "New ad findings reviewed", href: "/ads/opportunities", go: "Review findings", how: "Accept or dismiss each one." },
    { key: "rules", act: "Set ad rules to watch the account", label: "Ad rules watching the account", href: "/ads/rules", go: "Set rules", how: "Test a suggested rule on past days, then start it on Watch only.", only: "meta" },
    { key: "terms", act: "Review search terms", label: "Search terms reviewed", href: "/ads/google", go: "Google Ads", how: "Exclude searches that spend without results.", only: "google" },
    { key: "test", act: "Start one test", label: "One test running", href: "/ads/opportunities", go: "See ad ideas", how: "Test one thing at a time: offer, creative or audience." },
  ] },
  { key: "review", n: 7, title: "Review", repeat: "month", output: "Report sent, lessons noted, next month decided", items: [
    { key: "report", act: "Send last month's report", label: "Last month's report sent", href: "/reports", go: "Open reports", how: "Check the report, add your notes and send it." },
    { key: "quality", act: "Check lead or order quality with the client", label: "Lead or order quality checked with the client", href: "/results", go: "Leads & sales", how: "Ask which leads were real buyers. Cheap leads that never buy are not a win." },
    { key: "lessons", act: "Note what worked and what to stop", label: "What worked and what to stop noted", href: "/ads/opportunities", go: "Note ideas", how: "Carry the winners into next month's plan." },
  ] },
];

/** What the Hub can see for one client. */
export type AdFacts = {
  /** Offered services and whether the account is connected. */
  meta: { offered: boolean; connected: boolean }; google: { offered: boolean; connected: boolean };
  currency: string; ecommerce: boolean;
  budget: number | null; projected: number | null; daysGone: number;
  /** Goal and the most acceptable cost per lead or purchase. Google has no published standard here, so only the client's own limit applies. */
  goal: number | null; ownGoal: boolean; metaLimit: number | null; googleLimit: number | null;
  missingProfile: number;
  spend30: number; results30: number; meta7: { spend: number; results: number }; google7: { spend: number; results: number }; spend3: number;
  /** Connected platforms that have data, but not up to the last 2 days. */
  stale: string[]; /** Latest day with ad data in the last 60 days, and whether that is recent. */ lastData: string | null; fresh: boolean;
  tasks: number; creativeTasks: number; creativeDone: number; copy: number;
  alerts: number; changes: number; ideas: number; rules: number;
  report: "sent" | "draft" | "failed" | null; reportMonth: string;
};
export type AdTick = { at: string; by: string; /** Marked "not needed" rather than done. */ skip?: boolean };
export type AdTicks = Record<string, AdTick>;
type Auto = { ok: boolean; detail: string; /** Costs money or blocks results now. */ problem?: boolean; /** What to do about it, with a better place to do it. */ fix?: string; href?: string; go?: string };
export type AdItemState = AdItem & { id: string; status: "done" | "skipped" | "problem" | "open"; detail: string; auto: boolean; ticked: boolean };
export type AdStepState = { step: AdStep; items: AdItemState[]; done: number; total: number; problems: number; status: "done" | "problem" | "doing" | "todo" | "idle" };

const s = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const isRunning = (f: AdFacts) => f.meta7.spend + f.google7.spend > 0;

/** The Hub's own answer, or undefined when only a person knows. */
export function adAuto(id: string, f: AdFacts): Auto | undefined {
  const cash = (v: number) => money(v >= 100 ? Math.round(v) : v, f.currency), result = f.ecommerce ? "sale" : "lead", none = !f.meta.connected && !f.google.connected;
  switch (id) {
    case "setup.account": {
      const missing = [f.meta.offered && !f.meta.connected && "Meta", f.google.offered && !f.google.connected && "Google Ads"].filter(Boolean);
      return missing.length ? { ok: false, detail: `${missing.join(" and ")} not connected`, problem: none } : { ok: true, detail: "Connected" };
    }
    case "setup.tracking":
      if (!f.spend30) return { ok: false, detail: "No ad spend in the last 30 days, so nothing to check yet" };
      return f.results30 > 0 ? { ok: true, detail: `${s(Math.round(f.results30), result)} in 30 days` } : { ok: false, problem: true, detail: `${cash(f.spend30)} spent in 30 days and no ${result}s counted`, fix: "Check the pixel, conversion events and lead form before spending more." };
    case "setup.budget": return f.budget ? { ok: true, detail: `${cash(f.budget)} a month` } : { ok: false, detail: "Not set" };
    case "setup.goal": return f.goal ? { ok: true, detail: `${cash(f.goal)} per ${result} (${f.ownGoal ? "your value" : "standard"})` } : { ok: false, detail: `No standard for ${f.currency}. Type your own.` };
    case "setup.profile": return f.missingProfile ? { ok: false, detail: `${s(f.missingProfile, "key answer")} missing` } : { ok: true, detail: "Complete" };
    case "plan.tasks": return f.tasks ? { ok: true, detail: `${s(f.tasks, "task")} this month` } : { ok: false, detail: "No ad tasks this month" };
    case "create.copy": return f.copy ? { ok: true, detail: `${s(f.copy, "set")} written this month` } : { ok: false, detail: "None written in the Hub this month" };
    case "create.creatives": return f.creativeTasks ? { ok: f.creativeDone === f.creativeTasks, detail: `${f.creativeDone} of ${s(f.creativeTasks, "creative task")} done` } : undefined;
    case "launch.live":
      if (f.spend3 > 0) return { ok: true, detail: `${cash(f.spend3)} spent in the last 3 days` };
      return isRunning(f) && !f.stale.length ? { ok: false, problem: true, detail: "Ads stopped spending in the last 3 days", fix: "Check payment, rejected ads and end dates in the ad account. Tick this if you paused them on purpose." } : { ok: false, detail: "No ads are spending" };
    case "check.data":
      if (none) return { ok: false, detail: "No ad account connected" };
      if (f.stale.length) return { ok: false, problem: true, detail: `${f.stale.join(" and ")} data is more than 2 days old` };
      return !f.lastData ? { ok: false, detail: "No ad data in the last 60 days" } : { ok: f.fresh, detail: `Latest data: ${f.lastData}${f.fresh ? "" : ". That is fine if ads are paused"}` };
    case "check.pace": {
      if (!f.budget) return { ok: false, detail: "No monthly budget to compare with", fix: "Set it once and the Hub compares spend for you.", href: setup("automation"), go: "Set budget" };
      if (f.projected === null || f.daysGone < 3) return { ok: true, detail: "Too early in the month to judge" };
      const p = Math.round((f.projected / f.budget) * 100), text = `Heading for ${cash(f.projected)} of ${cash(f.budget)} (${p}%)`;
      return p > 110 ? { ok: false, problem: true, detail: text, fix: "Lower the budget of the costliest ad sets first, not the best ones." }
        : p < 85 ? { ok: false, detail: text, fix: "Raise budgets on ad sets under the goal cost, up to 20% at a time." } : { ok: true, detail: text };
    }
    case "check.cost": {
      const read = ([["Meta", f.meta7, f.metaLimit], ["Google", f.google7, f.googleLimit]] as const).filter(([, t]) => t.spend > 0).map(([name, t, limit]) => {
        const cost = t.results ? t.spend / t.results : null;
        // Without results, judge only after twice the limit is spent: before that it is too early.
        return { bad: limit === null ? false : cost === null ? t.spend >= limit * 2 : cost > limit, unknown: limit === null, text: `${name} ${cost === null ? `${cash(t.spend)} and no ${result}s` : `${cash(cost)} per ${result}`}${limit === null ? ", no limit set" : ` (limit ${cash(limit)})`}` };
      });
      if (!read.length) return { ok: false, detail: "No spend in the last 7 days" };
      const bad = read.some((r) => r.bad), text = `Last 7 days: ${read.map((r) => r.text).join(" · ")}`;
      return bad ? { ok: false, problem: true, detail: text, fix: "Pause ads that spent twice the goal without results, then test a new creative.", ...(f.meta.connected && f.metaLimit !== null && read[0].text.startsWith("Meta") && read[0].bad ? { href: "/ads/rules", go: "Open ad rules" } : {}) }
        : { ok: !read.some((r) => r.unknown), detail: text };
    }
    case "check.alerts": return f.alerts ? { ok: false, problem: true, detail: `${s(f.alerts, "ad alert")} open from the last 7 days` } : { ok: true, detail: "None open" };
    case "improve.changes": return f.changes ? { ok: false, detail: `${s(f.changes, "change")} waiting` } : { ok: true, detail: "Nothing waiting" };
    case "improve.ideas": return f.ideas ? { ok: false, detail: `${s(f.ideas, "finding")} to review` } : { ok: true, detail: "Nothing new" };
    case "improve.rules": return f.rules ? { ok: true, detail: `${s(f.rules, "rule")} watching` } : { ok: false, detail: "No rule is on" };
    case "review.report": return f.report === "sent" ? { ok: true, detail: `${f.reportMonth} report sent` } : { ok: false, detail: f.report === "draft" ? `${f.reportMonth} report is ready to check` : f.report === "failed" ? `${f.reportMonth} report didn't send` : `${f.reportMonth} report not made yet` };
  }
  return undefined;
}

/** India date of a tick, so a new week or month starts at midnight in India. */
const istDay = (at: string) => { const t = Date.parse(at); return Number.isNaN(t) ? "" : new Date(t + 5.5 * 36e5).toISOString().slice(0, 10); };
/** A tick counts only for the month or week it was made in. */
export function tickHolds(t: AdTick | undefined, repeat: Repeat, today: string): boolean {
  const day = t && istDay(t.at);
  return !!day && (repeat === "once" || (repeat === "month" ? day.slice(0, 7) === today.slice(0, 7) : monday(day) === monday(today)));
}

export function adStepStates(f: AdFacts, ticks: AdTicks, today: string): AdStepState[] {
  const running = isRunning(f);
  return AD_STEPS.map((step) => {
    const items = step.items.filter((i) => !i.only || (i.only === "meta" ? f.meta.offered : f.google.offered)).map((i): AdItemState => {
      const id = `${step.key}.${i.key}`, auto = adAuto(id, f), t = tickHolds(ticks[id], step.repeat, today) ? ticks[id] : undefined;
      const status = auto?.ok ? "done" : t ? (t.skip ? "skipped" : "done") : auto?.problem ? "problem" : "open";
      const by = t && !auto?.ok ? `${t.skip ? "Not needed" : "Ticked"}, ${t.by}` : "";
      return { ...i, id, status, auto: !!auto, ticked: !!by, how: auto?.fix ?? i.how, href: auto?.href ?? i.href, go: auto?.go ?? i.go, detail: [auto?.detail, by].filter(Boolean).join(" · ") };
    });
    const done = items.filter((i) => i.status === "done" || i.status === "skipped").length, problems = items.filter((i) => i.status === "problem").length;
    // Weekly steps only matter while ads run; a stale or broken account still shows as a problem.
    const idle = step.repeat === "week" && !running && !problems;
    return { step, items, done, total: items.length, problems, status: idle ? "idle" : problems ? "problem" : done === items.length ? "done" : done ? "doing" : "todo" };
  });
}

export type AdNext = { step: AdStep; item: AdItemState };
/** What to do now, most useful first: problems, then set-up, then this week's work while ads run, then the month's steps in order. One item per step. */
export function adNext(states: AdStepState[], max = 3): AdNext[] {
  const rank = (x: AdStepState) => x.step.repeat === "once" ? 0 : x.step.repeat === "week" ? 1 : 2;
  const live = states.filter((x) => x.status !== "idle"), order = [...live].sort((a, b) => rank(a) - rank(b) || a.step.n - b.step.n);
  const problems = order.flatMap((x) => x.items.filter((i) => i.status === "problem").map((item) => ({ step: x.step, item })));
  const seen = new Set(problems.map((p) => p.step.key));
  const open = order.flatMap((x) => { const item = seen.has(x.step.key) ? null : x.items.find((i) => i.status === "open"); return item ? [{ step: x.step, item }] : []; });
  return [...problems, ...open].slice(0, max);
}
export const adHref = (href: string, clientId: string) => {
  if (href.includes("{id}")) return href.replace("{id}", clientId);
  return `${href}${href.includes("?") ? "&" : "?"}client=${clientId}`;
};
