/**
 * Finds where an on-page value lives in a website's source code and rewrites it.
 * Only exact, unambiguous matches are edited; anything else becomes a manual task. Pure: no server imports.
 */
import { gunzipSync } from "node:zlib";
import type { ChangeField } from "../db/schema";
import { imageKey } from "./verify";

export const CODE_EXT = /\.(html?|php|jsx?|tsx?|mdx?|astro|vue|svelte|njk|liquid|hbs|handlebars|ejs|erb|twig|blade\.php|ya?ml|json|toml)$/i;
const SKIP_DIR = /(^|\/)(node_modules|\.git|\.next|dist|build|out|vendor|coverage|\.cache|public\/build)\//;

/** Reads a GitHub tarball (gzip + ustar) into path → text for source files under 400 KB. */
export function readTarball(gz: Buffer): Map<string, string> {
  const buf = gunzipSync(gz), files = new Map<string, string>();
  let off = 0, longName: string | null = null, paxPath: string | null = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a: number, n: number) => h.subarray(a, a + n).toString("utf8").replace(/\0[\s\S]*$/, "");
    const size = parseInt(str(124, 12).trim() || "0", 8), type = String.fromCharCode(h[156] || 48);
    const prefix = str(345, 155), name = longName ?? paxPath ?? (prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
    const body = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") { longName = body.toString("utf8").replace(/\0[\s\S]*$/, ""); continue; }
    if (type === "x") { const m = /\d+ path=([^\n]+)\n/.exec(body.toString("utf8")); paxPath = m ? m[1] : null; continue; }
    if (type === "g") continue;
    longName = null; paxPath = null;
    if (type !== "0" && type !== "\0") continue;
    const path = name.split("/").slice(1).join("/"); // drop the "owner-repo-sha/" root folder
    if (!path || SKIP_DIR.test(`/${path}`) || !CODE_EXT.test(path) || size > 400_000) continue;
    files.set(path, body.toString("utf8"));
  }
  return files;
}

export type Edit = { path: string; before: string; after: string };
export type Locate = { ok: true; edit: Edit } | { ok: false; reason: string };

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const htmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const count = (hay: string, needle: string) => (needle ? hay.split(needle).length - 1 : 0);

/** Words from the page address, used to choose between several files that hold the same text. */
const pathWords = (url: string) => { try { return new URL(url).pathname.split("/").filter(Boolean).map((p) => p.toLowerCase().replace(/\.[a-z]+$/, "")); } catch { return []; } };

function pickOne(hits: { path: string; n: number }[], url: string): { path: string } | { reason: string } {
  if (!hits.length) return { reason: "The current text was not found in the code." };
  const singles = hits.filter((h) => h.n === 1);
  if (hits.length === 1 && singles.length === 1) return singles[0];
  const words = pathWords(url);
  const scoped = singles.filter((h) => (words.length ? words.every((w) => h.path.toLowerCase().includes(w)) : /(^|\/)(index|home|page)\.[a-z]+$|^(app|src\/app|pages|src\/pages)\/(page|index)\.[a-z]+$/i.test(h.path)));
  if (scoped.length === 1) return scoped[0];
  return { reason: `The current text appears in ${hits.reduce((n, h) => n + h.n, 0)} places (${hits.slice(0, 3).map((h) => h.path).join(", ")}${hits.length > 3 ? "…" : ""}), so it was not changed automatically.` };
}

/** Plans one text replacement: the exact current value (raw or HTML-escaped) found exactly once. */
export function locateText(files: Map<string, string>, url: string, before: string, after: string): Locate {
  const variants = [...new Set([before, htmlEsc(before), before.replace(/'/g, "&#39;"), before.replace(/&/g, "&amp;")])].filter((v) => v.trim().length >= 4);
  if (!variants.length) return { ok: false, reason: "There is no current text to find in the code." };
  for (const v of variants) {
    const hits = [...files].map(([path, text]) => ({ path, n: count(text, v) })).filter((h) => h.n > 0);
    if (!hits.length) continue;
    const pick = pickOne(hits, url);
    if ("reason" in pick) return { ok: false, reason: pick.reason };
    const replacement = v === before ? after : htmlEsc(after);
    return { ok: true, edit: { path: pick.path, before: v, after: replacement } };
  }
  return { ok: false, reason: "The current text was not found in the code. It may come from a CMS or database." };
}

/** Plans an alt-text edit on the one <img> whose file name matches. */
export function locateAlt(files: Map<string, string>, url: string, src: string, alt: string): Locate {
  const key = imageKey(src);
  if (!key) return { ok: false, reason: "No image address." };
  const hits: { path: string; tag: string }[] = [];
  for (const [path, text] of files) for (const m of text.matchAll(/<(img|Image)\b[^>]*?\/?>/g)) {
    const s = /\bsrc\s*=\s*(?:\{\s*)?["'`]([^"'`]+)["'`]/.exec(m[0])?.[1];
    if (s && imageKey(s) === key) hits.push({ path, tag: m[0] });
  }
  const uniq = [...new Map(hits.map((h) => [`${h.path}|${h.tag}`, h])).values()];
  const perFile = [...uniq.reduce((m, h) => m.set(h.path, (m.get(h.path) ?? 0) + 1), new Map<string, number>())].map(([path, n]) => ({ path, n }));
  const pick = pickOne(perFile, url);
  if ("reason" in pick) return { ok: false, reason: pick.reason.replace("current text", "image") };
  const tag = uniq.find((h) => h.path === pick.path)!.tag, text = files.get(pick.path)!;
  if (count(text, tag) !== 1) return { ok: false, reason: "The image tag appears more than once in its file." };
  const safe = alt.replace(/"/g, "&quot;");
  const next = /\balt\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\})/.test(tag) ? tag.replace(/\balt\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\})/, `alt="${safe}"`) : tag.replace(/^<(img|Image)\b/, (m) => `${m} alt="${safe}"`);
  return { ok: true, edit: { path: pick.path, before: tag, after: next } };
}

export function locate(files: Map<string, string>, field: ChangeField, url: string, before: string, after: string, target: Record<string, string> = {}): Locate {
  if (field === "alt") return locateAlt(files, url, target.src ?? "", after);
  if (["title", "meta", "h1", "canonical", "og_title", "og_description"].includes(field)) return locateText(files, url, before, after);
  return { ok: false, reason: "This kind of change can't be made in code automatically yet." };
}

/** Applies an edit to file text; throws when the exact text is no longer there exactly once. */
export function applyEdit(text: string, e: Edit): string {
  if (count(text, e.before) !== 1) throw new Error(`The text in ${e.path} changed since it was located.`);
  return text.replace(new RegExp(escRe(e.before)), () => e.after);
}
