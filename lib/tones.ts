/**
 * Colour per area, so colour helps people find their way: each section of the app keeps one hue
 * everywhere it appears (menu icon, active tab, step). CSS classes `tone-<name>` set --tone / --tone-soft.
 */
export type Tone = "blue" | "amber" | "violet" | "teal" | "rose" | "sky" | "green" | "orange" | "pink" | "indigo" | "slate";

const BY_AREA: Record<string, Tone> = {
  dashboard: "blue", overview: "blue", profit: "green", inbox: "amber", approvals: "amber", tasks: "violet", worklog: "teal",
  alerts: "rose", reports: "sky", seo: "green", paid: "orange", ads: "orange", social: "pink", content: "violet",
  clients: "indigo", setup: "slate", settings: "slate",
};

/** Tone for a menu route ("/seo/rankings" → green) or a tab/channel key ("ads" → orange). */
export function toneOf(routeOrKey: string): Tone {
  const area = routeOrKey.replace(/^\//, "").split(/[/?#]/)[0];
  return BY_AREA[area] ?? "slate";
}

export const toneClass = (routeOrKey: string) => `tone-${toneOf(routeOrKey)}`;

/** A steady hue (0–359) per client name, so each client's avatar keeps its own colour. */
export function clientHue(name: string): number {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  // Skip the yellow-green band, which reads poorly as white-on-colour.
  const hue = h % 300;
  return hue < 45 ? hue : hue + 60;
}
