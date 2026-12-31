/**
 * Places in a client's “Areas served”. The box asks for a list, but people also write sentences. A list is taken as
 * typed. From a sentence only place names are taken, never pieces of it, and never a place it says no to. Cities, states
 * and countries come from the general lists; nothing about a client is written here. Pure, for the browser and the tests.
 */
import { countryHits } from "./countries";
import { PLACES, STATES, normKw } from "./seo-sop-keywords";

/** Words around place names in a sentence. None of them is a place by itself. */
const TALK = new Set(("a an the and or but also as at by for from in into of on to with within we us our you your they their it its this that these those who which where when is are was were be can could may might should must will would do does did has have had " +
  "all any each every other others more many several some few etc eg ie only mainly mostly primarily primary main major key especially currently soon based located present available pan across throughout around near nearby surrounding over whole entire large big small " +
  "serve serves served serving service services deliver delivers delivered delivery delivering sell sells selling sold ship ships shipped shipping supply supplies supplying export exports exporting import imports cover covers covered covering operate operates operating work works working reach reaches cater caters catering provide provides providing include includes including like such open run runs running " +
  "area areas city cities town towns village villages district districts state states country countries region regions zone zones location locations place places market markets territory territories tier customer customers client clients buyer buyers audience audiences " +
  "online offline retail wholesale local regional national nationwide international overseas abroad global worldwide everywhere anywhere head office offices branch branches centre centres center centers store stores shop shops outlet outlets showroom showrooms own partner partners").split(" "));
const talk = (w: string) => !/^\p{Lu}{2,4}$/u.test(w) && TALK.has(w.toLowerCase().replace(/[^\p{L}]/gu, ""));
/** These can end a place's own name: “Nehru Place”, “Salt Lake City”. */
const ENDS = new Set("city town village district state region zone place market area".split(" "));
/** These can follow a place without being about something else: “Goa only”. */
const AFTER = new Set("only but and or mainly mostly primarily primary especially currently now too also etc based".split(" "));
/** From a “no” to the end of its sentence, or to the “only” or “but” that turns it round. */
const REFUSED = /(?<![\p{L}\p{N}])(?:not(?!\s+(?:only|just))|no|never|nothing|nowhere|cannot|can't|don't|doesn't|won't|except|excluding|without|outside|beyond|avoid)(?![\p{L}\p{N}]).*?(?=(?<!\p{L})(?:only|but)(?!\p{L})|$)/giu;
const KNOWN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...PLACES, ...STATES].sort((a, b) => b.length - a.length).map((p) => p.replace(/ /g, "[ -]")).join("|")})(?![\\p{L}\\p{N}])`, "giu");
/** The cities, states and countries a text names, in the order written. */
function known(text: string): string[] {
  const hits: { at: number; name: string }[] = [], rest = text.replace(KNOWN, (m, at: number) => { hits.push({ at, name: m }); return "\u0001".repeat(m.length); });
  return [...hits, ...countryHits(rest)].sort((a, b) => a.at - b.at).map((h) => h.name);
}

/** The places, each once; whether the text says more than a list of places; and the entries of a list that name no place. */
export function readAreas(text: string | null | undefined): { places: string[]; loose: boolean; left: string[] } {
  const raw = (text ?? "").replace(/’/g, "'"), /* past the first word of a sentence: this writer gives names a capital */ capitals = /[\p{L}\p{N},)]\s+["“(]?\p{Lu}/u.test(raw), out = new Map<string, string>(), left: string[] = []; let loose = false;
  const keep = (names: string[]) => { for (const x of names) { const k = normKw(x); if (k && !out.has(k)) out.set(k, x); } };
  // A full stop ends a sentence, but not in “U.P.”, “St. Mary's” or “1.5”.
  for (const part of raw.split(/[\n;•|]|[!?](?=\s|$)|(?<=[\p{L}\p{N})]{3})\.(?=\s|$)/u)) {
    const item = part.replace(/^\s*(?:[-*–]|\d{1,2}[.)])\s+/, "");
    let line = item.replace(REFUSED, " "); const refused = line !== item;
    const label = /^([^:]*):/.exec(line)?.[1];
    if (label !== undefined && label.trim().split(/\s+/).every(talk)) line = line.slice(label.length + 1);
    if (line.trim() !== item.trim()) loose = true;
    const found: { names: string[]; plain: boolean; /** What to take instead when the line turns out to be talk. */ else?: string[]; as: string }[] = []; let sentence = line.includes(":");
    // “Haryana 122002”: a PIN code is no part of the name.
    for (const piece of line.replace(/\b\d{4,}\b/g, " ").split(/[,()/]|\s(?:and|or|plus|&|\+|[-–—])\s/i)) {
      const words = piece.trim().replace(/^["“']+|["”']+$/g, "").replace(/(?<!\.\p{L})\.$/u, "").split(/\s+/).filter(Boolean); if (!words.length) continue;
      let from = 0, to = words.length; while (from < to && talk(words[from])) from++;
      while (to > from + 1 && AFTER.has(words[to - 1].toLowerCase())) to--;
      const rest = words.slice(from, to), name = rest.join(" "), cut = rest.length < words.length; if (!rest.length) { found.push({ names: [], plain: false, as: words.join(" ") }); continue; }
      const titled = rest.every((w) => !/^\p{Ll}/u.test(w) || w === "of"), last = rest.length - 1;
      if (rest.length > (titled ? 6 : 4)) sentence = true;
      const inside = known(name), chatty = rest.some((w, i) => talk(w) && !(i && i === last && ENDS.has(w.toLowerCase())));
      const whole = /^\p{L}[\p{L}\p{M}\p{N} .'&-]{1,59}$/u.test(name) && inside.length < 2 && !(inside.length && (chatty || name.includes("-"))) && (titled || (!chatty && rest.length <= 4 && (!cut || !capitals)));
      found.push({ names: whole ? [name] : inside, plain: whole && !cut, else: whole && !titled && capitals ? inside : undefined, as: words.join(" ") });
    }
    if (sentence) { loose = true; keep(known(line)); continue; }
    // “Focus on search, festivals and gifts”: beside talk, a word without a capital is only a place when it is a known one.
    const plain = found.every((f) => f.plain); if (!plain) loose = true;
    for (const f of found) { const names = plain ? f.names : f.else ?? f.names; if (!names.length && !refused) left.push(f.as); keep(names); }
  }
  return { places: [...out.values()], loose, left };
}
export const placesIn = (text: string | null | undefined, max = 60) => readAreas(text).places.slice(0, max);
const some = (l: string[], n: number) => `${l.slice(0, n).join(", ")}${l.length > n ? ` and ${l.length - n} more` : ""}`;
/** What was read, for a person to check before it is saved. */
export const areasSay = (r: { places: string[]; left: string[] }) => `Areas served: ${r.places.length ? some(r.places, 15) : "none yet"}.${r.left.length ? ` Left out, because they don't read as a place: ${some(r.left, 5)}.` : ""}`;
