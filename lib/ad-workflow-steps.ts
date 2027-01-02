/**
 * The Ads workflow, built like the SEO one: four phases on the bar on top of every Ads page, and each step is the page where its work is done.
 * It guides, it never blocks. The Hub ticks what it can see; a person ticks the few things it can't. Monthly and weekly ticks start again by India time.
 * Pure (no server imports) so scripts/test-ad-workflow.mjs can import it.
 */
import { monday } from "./editorial-policy";
import { money, num } from "./format";

export type AdStepKey = "accounts" | "goals" | "write" | "meta" | "google" | "changes" | "rules" | "report";
export type AdPhaseKey = "setup" | "create" | "campaigns" | "improve";
export type Repeat = "once" | "month" | "week";
/** `id` is what a tick is saved under, so it must never change. `live`: only matters while ads are spending. */
export type AdItem = { id: string; /** As a job to do. */ act: string; /** As something done. */ label: string; repeat: Repeat; /** How to do it, shown while it is open. */ how: string; /** Where to do it, when that is not the step's own page. */ href?: string; go?: string; live?: true };
export type AdStep = { key: AdStepKey; title: string; output: string; href: string; act: string; only?: "meta" | "google"; items: AdItem[] };

/** `{id}` becomes the client's id; every other link gets ?client=. */
const setup = (section: string) => `/clients/{id}/edit#${section}`;
const platformItems = (p: "meta" | "google", name: string): AdItem[] => [
  { id: `${p}.data`, act: `Bring ${name} data up to date`, label: "Data is up to date", repeat: "week", live: true, href: "/clients/{id}", go: "Open client", how: "Sync the client, or reconnect the account." },
  { id: `${p}.live`, act: `Get ${name} delivering`, label: "Ads are delivering", repeat: "week", how: "Build and start the ads in the ad account. The Hub checks spend in the last 3 days." },
  { id: `${p}.cost`, act: `Bring the ${name} cost per result down`, label: "Cost per result is within your limit", repeat: "week", live: true, how: "Find the campaigns and ads that cost the most per result." },
];
export const AD_STEPS: AdStep[] = [
  { key: "accounts", title: "Accounts & tracking", href: "/ads/setup", act: "Check the accounts", output: "Accounts connected, results counted, budget set", items: [
    { id: "setup.account", act: "Connect the ad accounts", label: "Ad accounts connected", repeat: "once", href: setup("channels"), go: "Connect account", how: "Link the client's Meta and Google ad accounts." },
    { id: "setup.tracking", act: "Get leads or sales counted", label: "Leads or sales are being counted", repeat: "once", how: "The Hub checks this once ads have spent money." },
    { id: "setup.tested", act: "Send one test lead or order", label: "Test lead or order showed in the ad account", repeat: "once", how: "Fill the form or place an order yourself, then look for it in the ad account." },
    { id: "setup.budget", act: "Set the monthly budget", label: "Monthly budget set", repeat: "once", href: setup("automation"), go: "Set budget", how: "Needed for spend pace and budget alerts." },
    { id: "setup.profile", act: "Fill in the business profile", label: "Business profile filled in", repeat: "once", href: setup("ai-profile"), go: "Fill profile", how: "Ad copy and ideas use only these facts." },
  ] },
  { key: "goals", title: "Ad standards", href: "/ads/standards", act: "Set the goal cost", output: "What a good cost per lead or sale is for this client", items: [
    { id: "setup.goal", act: "Set the goal cost", label: "Goal cost set", repeat: "once", how: "Use the standard, or type what the client can afford per lead or sale." },
  ] },
  { key: "write", title: "Write ads", href: "/ads/ad-copy", act: "Write ads", output: "New copy each month, approved by the client", items: [
    { id: "create.copy", act: "Write new ad copy", label: "New ad copy written this month", repeat: "month", how: "Write a few different angles, not small word changes." },
    { id: "create.approved", act: "Get the client's yes on the new ads", label: "Client approved the new ads", repeat: "month", how: "Get a yes on copy and images before they go in the ad account." },
  ] },
  { key: "meta", title: "Meta Ads", href: "/ads/meta", act: "Open Meta Ads", only: "meta", output: "Campaigns, ad sets and ads checked every week", items: [
    ...platformItems("meta", "Meta Ads"),
    { id: "check.ads", act: "Compare the best and weakest Meta ads", label: "Best and weakest ads compared", repeat: "week", live: true, how: "Open the Ads tab. Note what the best ad does differently." },
  ] },
  { key: "google", title: "Google Ads", href: "/ads/google", act: "Open Google Ads", only: "google", output: "Campaigns and search terms checked every week", items: [
    ...platformItems("google", "Google Ads"),
    { id: "improve.terms", act: "Review Google search terms", label: "Search terms reviewed", repeat: "week", live: true, how: "Exclude searches that spend without results." },
  ] },
  { key: "changes", title: "Ad changes", href: "/ads/changes", act: "Review changes", output: "Spend on budget, alerts handled, every waiting change decided", items: [
    { id: "check.alerts", act: "Handle ad alerts", label: "Ad alerts handled", repeat: "week", href: "/alerts", go: "Open alerts", how: "Fix or resolve each ad alert." },
    { id: "check.pace", act: "Bring spend back to budget", label: "Spend is on budget", repeat: "week", live: true, how: "Compare this month's spend with the budget." },
    { id: "improve.changes", act: "Decide on waiting ad changes", label: "Ad changes approved or rejected", repeat: "week", how: "Say yes or no to each drafted change." },
    { id: "improve.ideas", act: "Review new ad findings", label: "New ad findings reviewed", repeat: "week", href: "/ads/opportunities", go: "Review findings", how: "Accept or dismiss each one." },
  ] },
  { key: "rules", title: "Ad rules", href: "/ads/rules", act: "Set rules", only: "meta", output: "Rules that watch the account every morning", items: [
    { id: "improve.rules", act: "Set ad rules to watch the account", label: "Ad rules watching the account", repeat: "week", how: "Test a suggested rule on past days, then start it on Watch only." },
  ] },
  { key: "report", title: "Ads report", href: "/ads/reports", act: "Open the report", output: "Last month reported, lead quality checked", items: [
    { id: "review.report", act: "Send last month's report", label: "Last month's report sent", repeat: "month", href: "/reports", go: "Open reports", how: "Check the report, add your notes and send it." },
    { id: "review.quality", act: "Check lead or order quality with the client", label: "Lead or order quality checked with the client", repeat: "month", href: "/results", go: "Leads & sales", how: "Ask which leads were real buyers. Cheap leads that never buy are not a win." },
  ] },
];
export type AdPhase = { key: AdPhaseKey; n: number; title: string; what: string; steps: AdStepKey[]; /** Other pages of the phase, without a step number. */ more: { slug: string; label: string; google?: true }[] };
export const AD_PHASES: AdPhase[] = [
  { key: "setup", n: 1, title: "Set up", what: "Once per client: accounts, tracking, budget and goal.", steps: ["accounts", "goals"], more: [] },
  { key: "create", n: 2, title: "Create", what: "Every month: new ads from the client's facts and results.", steps: ["write"], more: [{ slug: "opportunities", label: "Ad ideas" }] },
  { key: "campaigns", n: 3, title: "Campaigns", what: "Every week: what runs, what it costs, what to stop.", steps: ["meta", "google"], more: [{ slug: "shopping", label: "Shopping", google: true }] },
  { key: "improve", n: 4, title: "Improve", what: "Every week: approve changes, let rules watch, then report.", steps: ["changes", "rules", "report"], more: [] },
];

export type AdOffer = { meta: boolean; google: boolean };
/** This client's steps, numbered without gaps: no Google steps for a Meta-only client. */
export const adSteps = (o: AdOffer): (AdStep & { n: number })[] => AD_STEPS.filter((x) => !x.only || o[x.only]).map((x, i) => ({ ...x, n: i + 1 }));
/** The bar's second row for a phase. */
export const adPhaseRow = (p: AdPhase, o: AdOffer) => ({ steps: adSteps(o).filter((x) => p.steps.includes(x.key)), more: p.more.filter((m) => !m.google || o.google) });
/** The phase and step an Ads page belongs to. The overview belongs to none. */
export function adPlace(path: string): { phase: AdPhase; step: AdStepKey | null; slug: string } | null {
  const slug = path.startsWith("/ads/") ? path.slice(5).split("/")[0] : "", step = slug ? AD_STEPS.find((x) => x.href === `/ads/${slug}`)?.key ?? null : null;
  const phase = AD_PHASES.find((p) => (step ? p.steps.includes(step) : !!slug && p.more.some((m) => m.slug === slug)));
  return phase ? { phase, step, slug } : null;
}

/** What the Hub can see for one client. */
export type PlatformFacts = { offered: boolean; connected: boolean; /** Any day with data in the last 30 days. Without one, a spend of 0 there is unknown. */ data30: boolean; spend30: number; results30: number; spend7: number; results7: number; spend3: number;
  /** The highest cost per lead or purchase to accept. Google has no published standard here, so only the client's own limit applies. */ limit: number | null;
  /** Latest day with data in the last 60 days, and whether it stopped arriving while ads were spending. */ last: string | null; stale: boolean };
export type AdFacts = {
  meta: PlatformFacts; google: PlatformFacts; currency: string; ecommerce: boolean;
  budget: number | null; projected: number | null; daysGone: number; goal: number | null; ownGoal: boolean; missingProfile: number;
  copy: number; alerts: number; changes: number; ideas: number; rules: number;
  report: "sent" | "draft" | "failed" | null; reportMonth: string;
};
export type AdTick = { at: string; by: string; /** Marked "not needed" rather than done. */ skip?: boolean };
export type AdTicks = Record<string, AdTick>;
type Auto = { ok: boolean; detail: string; /** Costs money or blocks results now. */ problem?: boolean; /** What to do about it, with a better place to do it. */ fix?: string; href?: string; go?: string };
export type AdItemState = Omit<AdItem, "href" | "go"> & { href: string; go: string; status: "done" | "skipped" | "problem" | "open" | "idle"; detail: string; auto: boolean; ticked: boolean };
export type AdStepState = { step: AdStep & { n: number }; items: AdItemState[]; done: number; total: number; problems: number; status: "done" | "problem" | "doing" | "todo" | "idle" };

const s = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const isRunning = (f: AdFacts) => f.meta.spend7 + f.google.spend7 > 0;

/** Checks that Meta and Google share, one platform at a time. */
function platformAuto(check: string, p: PlatformFacts, name: string, f: AdFacts, cash: (v: number) => string, result: string): Auto | undefined {
  if (!p.connected) return { ok: false, detail: `${name} is not connected`, fix: "Connect the account first.", href: setup("channels"), go: "Connect account" };
  if (check === "data") return p.stale ? { ok: false, problem: true, detail: `${p.last ? `Latest data: ${p.last}. ` : ""}New days stopped arriving` } : { ok: !!p.last, detail: p.last ? `Latest data: ${p.last}` : "No ad data in the last 60 days" };
  if (check === "live") {
    if (p.spend3 > 0) return { ok: true, detail: `${cash(p.spend3)} spent in the last 3 days` };
    return p.spend7 > 0 && !p.stale ? { ok: false, problem: true, detail: "Ads stopped spending in the last 3 days", fix: "Check payment, rejected ads and end dates in the ad account. Tick this if you paused them on purpose." } : { ok: false, detail: "No ads are spending" };
  }
  if (check !== "cost") return undefined;
  if (!p.spend7) return { ok: false, detail: "No spend in the last 7 days" };
  const cost = p.results7 ? p.spend7 / p.results7 : null, text = `Last 7 days: ${cost === null ? `${cash(p.spend7)} and no ${result}s` : `${cash(cost)} per ${result}`}`;
  if (p.limit === null) return { ok: false, detail: `${text}, no limit set`, fix: "Set the highest cost you accept and the Hub checks it for you.", href: setup("automation"), go: "Set limit" };
  // Without results, judge only after twice the limit is spent: before that it is too early.
  const bad = cost === null ? p.spend7 >= p.limit * 2 : cost > p.limit;
  return { ok: !bad, problem: bad || undefined, detail: `${text} (limit ${cash(p.limit)})`, ...(bad ? { fix: "Pause ads that spent twice the goal without results, then test a new creative." } : {}) };
}

/** The Hub's own answer, or undefined when only a person knows. */
export function adAuto(id: string, f: AdFacts): Auto | undefined {
  const cash = (v: number) => money(v >= 100 ? Math.round(v) : v, f.currency), result = f.ecommerce ? "sale" : "lead", spend30 = f.meta.spend30 + f.google.spend30, results30 = f.meta.results30 + f.google.results30;
  const [area, check] = id.split(".");
  if (area === "meta" || area === "google") return platformAuto(check, f[area], area === "meta" ? "Meta Ads" : "Google Ads", f, cash, result);
  switch (id) {
    case "setup.account": {
      const missing = [f.meta.offered && !f.meta.connected && "Meta", f.google.offered && !f.google.connected && "Google Ads"].filter(Boolean);
      return missing.length ? { ok: false, detail: `${missing.join(" and ")} not connected`, problem: !f.meta.connected && !f.google.connected } : { ok: true, detail: "Connected" };
    }
    case "setup.tracking":
      if (!spend30) return { ok: false, detail: `${!f.meta.connected && !f.google.connected ? "No ad account connected" : `No ad ${f.meta.data30 || f.google.data30 ? "spend" : "data"} in the last 30 days`}, so nothing to check yet` };
      return results30 > 0 ? { ok: true, detail: `${s(Math.round(results30), result)} in 30 days` } : { ok: false, problem: true, detail: `${cash(spend30)} spent in 30 days and no ${result}s counted`, fix: "Check the pixel, conversion events and lead form before spending more." };
    case "setup.budget": return f.budget ? { ok: true, detail: `${cash(f.budget)} a month` } : { ok: false, detail: "Not set" };
    case "setup.goal": return f.goal ? { ok: true, detail: `${cash(f.goal)} per ${result} (${f.ownGoal ? "your value" : "standard"})` } : { ok: false, detail: `No standard for ${f.currency}. Type your own.` };
    case "setup.profile": return f.missingProfile ? { ok: false, detail: `${s(f.missingProfile, "key answer")} missing` } : { ok: true, detail: "Complete" };
    case "create.copy": return f.copy ? { ok: true, detail: `${s(f.copy, "set")} written` } : { ok: false, detail: "None written in the Hub this month" };
    case "check.pace": {
      if (!f.budget) return { ok: false, detail: "No monthly budget to compare with", fix: "Set it once and the Hub compares spend for you.", href: setup("automation"), go: "Set budget" };
      if (f.projected === null || f.daysGone < 3) return { ok: true, detail: "Too early in the month to judge" };
      const p = Math.round((f.projected / f.budget) * 100), text = `Heading for ${cash(f.projected)} of ${cash(f.budget)} (${p}%)`;
      return p > 110 ? { ok: false, problem: true, detail: text, fix: "Lower the budget of the costliest ad sets first, not the best ones." }
        : p < 85 ? { ok: false, detail: text, fix: "Raise budgets on ad sets under the goal cost, up to 20% at a time." } : { ok: true, detail: text };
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
  return adSteps({ meta: f.meta.offered, google: f.google.offered }).map((step) => {
    const running = step.only ? f[step.only].spend7 > 0 : isRunning(f);
    const items = step.items.map((i): AdItemState => {
      const auto = adAuto(i.id, f), t = tickHolds(ticks[i.id], i.repeat, today) ? ticks[i.id] : undefined;
      // Weekly checks wait until ads spend; something broken still shows.
      const status = auto?.ok ? "done" : t ? (t.skip ? "skipped" : "done") : auto?.problem ? "problem" : i.live && !running ? "idle" : "open";
      const by = t && !auto?.ok ? `${t.skip ? "Not needed" : "Ticked"}, ${t.by}` : "";
      return { ...i, status, auto: !!auto, ticked: !!by, how: auto?.fix ?? i.how, href: auto?.href ?? i.href ?? step.href, go: auto?.go ?? i.go ?? step.act, detail: [auto?.detail, by].filter(Boolean).join(" · ") };
    });
    const count = items.filter((i) => i.status !== "idle"), done = count.filter((i) => i.status === "done" || i.status === "skipped").length, problems = items.filter((i) => i.status === "problem").length;
    return { step, items, done, total: count.length, problems, status: !count.length ? "idle" : problems ? "problem" : done === count.length ? "done" : done ? "doing" : "todo" };
  });
}
export type AdPhaseState = { phase: AdPhase; steps: AdStepState[]; done: number; total: number; problems: number; open: AdItemState | null };
export const adPhaseStates = (states: AdStepState[]): AdPhaseState[] => AD_PHASES.map((phase) => {
  const steps = states.filter((x) => phase.steps.includes(x.step.key)), sum = (k: "done" | "total" | "problems") => steps.reduce((n, x) => n + x[k], 0), items = steps.flatMap((x) => x.items);
  return { phase, steps, done: sum("done"), total: sum("total"), problems: sum("problems"), open: items.find((i) => i.status === "problem") ?? items.find((i) => i.status === "open") ?? null };
});

export type AdNext = { step: AdStep & { n: number }; item: AdItemState };
/** What to do now: problems first, then the open items in step order. */
export function adNext(states: AdStepState[], max = 5): AdNext[] {
  const of = (status: string) => states.flatMap((x) => x.items.filter((i) => i.status === status).map((item) => ({ step: x.step, item })));
  return [...of("problem"), ...of("open")].slice(0, max);
}
export const adHref = (href: string, clientId: string) => {
  if (href.includes("{id}")) return href.replace("{id}", clientId);
  return `${href}${href.includes("?") ? "&" : "?"}client=${clientId}`;
};
