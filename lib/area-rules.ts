/**
 * Places in a client's “Areas served”. The box asks for a list, but people also write sentences. A list is taken as
 * typed. From a sentence only place names are taken, never pieces of it, and never a place it says no to. Cities, towns,
 * states and countries come from the general lists; nothing about a client is written here. Pure, for the browser and the
 * tests.
 */
import { countryHits } from "./countries";
import { AREA_SHORT, TOWNS_IN, TOWN_NAMES, TOWN_WORDS } from "./india-towns";
import { CITIES_IN, PLACES, SAME_CITY, STATES, inIndia, normKw, splitList } from "./seo-sop-keywords";

/** Words around place names in a sentence. None of them is a place by itself. */
const TALK = new Set(("a an the and or but also as at by for from in into of on to with within we us our you your they their it its this that these those who which where when is are was were be can could may might should must will would do does did has have had " +
  "all any each every other others more many several some few etc eg ie only mainly mostly primarily primary main major key especially currently soon based located present available pan across throughout around near nearby surrounding over whole entire large big small " +
  "serve serves served serving service services deliver delivers delivered delivery delivering sell sells selling sold ship ships shipped shipping supply supplies supplying export exports exporting import imports cover covers covered covering operate operates operating work works working reach reaches cater caters catering provide provides providing include includes including like such open run runs running " +
  "area areas city cities town towns village villages district districts state states country countries region regions zone zones location locations place places market markets territory territories tier customer customers client clients buyer buyers audience audiences " +
  "online offline retail wholesale local regional national nationwide international overseas abroad global worldwide everywhere anywhere head office offices branch branches centre centres center centers store stores shop shops outlet outlets showroom showrooms own partner partners").split(" "));
const talk = (w: string) => !/^\p{Lu}(?:\p{Lu}{1,3}|\d+)$/u.test(w) && TALK.has(w.toLowerCase().replace(/[^\p{L}]/gu, ""));
/** These can end a place's own name: “Nehru Place”, “Salt Lake City”. */
const ENDS = new Set("city town village district state region zone place market area".split(" "));
/** These can follow a place without being about something else: “Goa only”. */
const AFTER = new Set("only but and or mainly mostly primarily primary especially currently now too also etc based".split(" "));
/** These can start one, before a name nobody knows: “Market Yard”, “Town Hall”. */
const STARTS = new Set(["main", "market", "town"]);
/** “HQ Pune”: where the office is, never part of the name. */
const HQ = /^(?:h\.?q|h\.?o|headquarter(?:s|ed)?|situated)\.?$/i;
/** From a “no” to the end of its sentence, or to the “only” or “but” that turns it round. */
const REFUSED = /(?<![\p{L}\p{N}])(?:not(?!\s+(?:only|just))|no|never|nothing|nowhere|cannot|can't|don't|doesn't|won't|except|excluding|without|outside|beyond|avoid)(?![\p{L}\p{N}]).*?(?=(?<!\p{L})(?:only|but)(?!\p{L})|$)/giu;
const oneOf = (names: string[]) => [...new Set(names)].sort((a, b) => b.length - a.length).map((p) => p.replace(/ /g, "[ -]")).join("|");
const KNOWN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${oneOf([...PLACES, ...STATES])})(?![\\p{L}\\p{N}])`, "giu");
/** Smaller towns, regions, second names and “UP”. A sentence also uses such names for what is sold, so they count only where they stand like a place. */
const TOWN = new RegExp(`(?<![\\p{L}\\p{N}.])(?:delhi[ -]ncr|${oneOf([...Object.keys(CITIES_IN), ...Object.keys(TOWNS_IN), ...SAME_CITY.flat(), ...TOWN_NAMES.flat(), ...Object.values(TOWN_WORDS).flat(), ...Object.keys(AREA_SHORT).filter((s) => s.length > 2)])}|${Object.keys(AREA_SHORT).filter((s) => s.length === 2).map((s) => s.split("").join("\\.?")).join("|")})(?![\\p{L}\\p{N}])`, "giu");
const NAMED_NEXT = new RegExp(`^(?:${KNOWN.source}|${TOWN.source})`, "iu"), LISTED = new RegExp(`(?:${KNOWN.source}|${TOWN.source})\\s*(?:[,/&]|,?\\s(?:and|or|plus))\\s+$`, "iu"), EVERYDAY = new Set(TOWN_WORDS.everyday);
const BEFORE = /(?<!\p{L})(?:in|at|near|to|from|of|across|around|throughout|over|within)\s+(?:the\s+)?$/iu;
/** “Made in Khurja” is where the goods are from. */
const MADE = /(?<!\p{L})(?:(?:made|manufactured|produced|crafted|woven|grown|sourced|bought|brought)\s+(?:\p{L}+\s+){0,2}(?:in|at|from|by)|com(?:e|es|ing)\s+from)\s+(?:the\s+)?$/iu;
/** “Rohtak Road” is an address, often in another city. */
const STREET = /^\s+(?:(?:main\s+)?(?:road|rd)|highway|bypass|phatak|phata|naka|chungi|gate|house|vihar|nagar|garden|hill|colony|chowk|circle|street|marg|enclave|dham)(?!\p{L})/iu;
const stands = (text: string, at: number, name: string) => {
  const before = text.slice(0, at), after = text.slice(at + name.length), next = /^\s+([\p{L}\p{N}]+)/u.exec(after)?.[1], led = BEFORE.test(before) || LISTED.test(before);
  if (MADE.test(before) || STREET.test(after) || (/^\p{L}\.?\p{L}$/u.test(name) ? name !== name.toUpperCase() : EVERYDAY.has(normKw(name)) && !led)) return false;
  return led || !next || talk(next) || AFTER.has(next.toLowerCase()) || NAMED_NEXT.test(after.trimStart());
};
/** The cities, towns, states and countries a text names, in the order written. */
function known(text: string, towns = true): string[] {
  const hits: { at: number; name: string }[] = [], hide = (m: string, at: number) => { hits.push({ at, name: m }); return "\u0001".repeat(m.length); };
  const rest = (towns ? text.replace(TOWN, (m, at: number) => (stands(text, at, m) ? hide(m, at) : m)) : text).replace(KNOWN, hide);
  return [...hits, ...countryHits(rest)].sort((a, b) => a.at - b.at).map((h) => h.name);
}

const isCountry = (name: string) => { const h = countryHits(name); return h.length === 1 && h[0].name.length === name.length; };
/** What stands between the places of a line. */
const BETWEEN = /([,:()/]|\s(?:and|or|plus|&|\+|[-–—])\s)/i;
/** Where the business sits or where its goods come from, before the place and after it. */
const SEAT = /(?<!\p{L})(?:based|located|situated|headquarter(?:s|ed)?|h\.?q|h\.?o|offices?|address|registered|from|made|manufactured|produced|crafted|sourced|factory|factories|plant|warehouses?|godowns?)(?!\p{L})/iu;
const SEAT_AFTER = /^[\s-]*(?:based|h\.?q|h\.?o|headquarters?|(?:(?:head|main|registered|corporate)\s+)?offices?|factory|plant|warehouse|godown)(?!\p{L})/iu;
/** The names a line gives as served. A place it names for another reason (its address, what is made there) isn't one; a bare name goes with the one before it. */
function servedIn(line: string, names: string[]): string[] {
  if (!names.length) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "giu"), out: string[] = [], words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^\d/.test(w)), bits = line.split(BETWEEN); let on = true, last = -1;
  for (let i = 0; i < bits.length; i += 2) {
    const bit = bits[i], hits = [...bit.matchAll(re)], quiet = words(bit.replace(re, " ")).every((w) => talk(w) || AFTER.has(w.toLowerCase())); let from = 0;
    if (!hits.length && SEAT.test(bit)) { on = false; if (bits[i - 1] === "(" && last >= 0 && quiet) out.splice(last, 1); }
    last = -1;
    hits.forEach((h, n) => {
      const end = h.index + h[0].length, pre = bit.slice(from, h.index), post = bit.slice(end, hits[n + 1]?.index), seat = SEAT_AFTER.exec(post);
      if (words(`${pre} ${post}`).some((w) => !/^(?:in|at|near)$/i.test(w))) on = !seat && !SEAT.test(pre) && (quiet || BEFORE.test(pre) || isCountry(h[0]));
      if (on) last = out.push(h[0]) - 1;
      from = end + (seat?.[0].length ?? 0);
    });
  }
  return out;
}
const EVERYWHERE = "(?:(?:all over|all|across|around|throughout|anywhere in|any part of|whole|entire|rest of)\\s+(?:(?:the|of)\\s+)*";
/** A text that serves everyone without naming a country. */
const NATION = new RegExp(`(?<!\\p{L})(?:nation[- ]?wide|country[- ]?wide|nationally|${EVERYWHERE}(?:country|nation)))(?!\\p{L})`, "iu"), WORLD = new RegExp(`(?<!\\p{L})(?:world[- ]?wide|globally|(?:everywhere|anywhere)(?!\\s+(?:in|near|around|within|across)(?!\\p{L}))|${EVERYWHERE}(?:world|globe)))(?!\\p{L})`, "iu");

type Read = { places: string[]; loose: boolean; left: string[]; /** those it gives as served, by normKw */ served: Set<string>; /** serves everyone, in words */ wide: "Nationwide" | "Worldwide" | null };
function parse(text: string | null | undefined): Read {
  const raw = (text ?? "").replace(/’/g, "'"), /* past the first word of a sentence: this writer gives names a capital */ capitals = /[\p{L}\p{N},)]\s+["“(]?\p{Lu}/u.test(raw), out = new Map<string, string>(), left: string[] = [], served = new Set<string>(); let loose = false, wide: Read["wide"] = null;
  // A full stop ends a sentence, but not in “U.P.”, “St. Mary's” or “1.5”.
  for (const part of raw.split(/[\n;•|]|[!?](?=\s|$)|(?<=[\p{L}\p{N})]{3})\.(?=\s|$)/u)) {
    const item = part.replace(/^\s*(?:[-*–]|\d{1,2}[.)])\s+/, "");
    let line = item.replace(REFUSED, " "); const refused = line !== item, said = line, here: string[] = [];
    const keep = (names: string[]) => { for (const x of names) { const k = normKw(x); if (k) { here.push(x); if (!out.has(k)) out.set(k, x); } } }, done = () => { for (const x of servedIn(said, here)) served.add(normKw(x)); };
    const label = /^([^:]*):/.exec(line)?.[1];
    if (label !== undefined && label.trim().split(/\s+/).every(talk)) line = line.slice(label.length + 1);
    if (line.trim() !== item.trim()) loose = true;
    wide = WORLD.test(said) ? "Worldwide" : wide ?? (NATION.test(said) ? "Nationwide" : null);
    const found: { names: string[]; plain: boolean; /** What to take instead when the line turns out to be talk. */ else?: string[]; as: string }[] = []; let sentence = line.includes(":");
    // “Haryana 122002”: a PIN code is no part of the name.
    for (const piece of line.replace(/\b\d{4,}\b/g, " ").split(/[,()/]|\s(?:and|or|plus|&|\+|[-–—])\s/i)) {
      const words = piece.trim().replace(/^["“']+|["”']+$/g, "").replace(/(?<!\.\p{L})\.$/u, "").split(/\s+/).filter(Boolean); if (!words.length) continue;
      let from = 0, to = words.length; while (from < to && (talk(words[from]) || HQ.test(words[from]))) from++;
      if (from && from < to && STARTS.has(words[from - 1].toLowerCase()) && /^\p{Lu}/u.test(words[from - 1]) && /^[\p{Lu}\p{N}]/u.test(words[from]) && !known(words.slice(from, to).join(" ")).length) from--;
      while (to > from + 1 && (AFTER.has(words[to - 1].toLowerCase()) || HQ.test(words[to - 1]))) to--;
      const rest = words.slice(from, to), name = rest.join(" "), cut = rest.length < words.length; if (!rest.length || /^(?:world|globe|nation)$/i.test(name)) { found.push({ names: [], plain: false, as: words.join(" ") }); continue; }
      const titled = rest.every((w) => !/^\p{Ll}/u.test(w) || w === "of"), last = rest.length - 1;
      if (rest.length > (titled ? 6 : 4)) sentence = true;
      const inside = known(name), chatty = rest.some((w, i) => talk(w) && !(i && i === last && ENDS.has(w.toLowerCase()))), one = inside[0] === name;
      const whole = /^\p{L}[\p{L}\p{M}\p{N} .'&-]{1,59}$/u.test(name) && (one || known(name, false).length < 2) && !(inside.length && !one && (chatty || name.includes("-"))) && (titled || (!chatty && rest.length <= 4 && (!cut || !capitals)));
      found.push({ names: whole ? [name] : inside, plain: whole && !cut, else: whole && !titled && capitals ? inside : undefined, as: words.join(" ") });
    }
    if (sentence) { loose = true; keep(known(line)); done(); continue; }
    // “Focus on search, festivals and gifts”: beside talk, a word without a capital is only a place when it is a known one.
    const plain = found.every((f) => f.plain); if (!plain) loose = true;
    for (const f of found) { const names = plain ? f.names : f.else ?? f.names; if (!names.length && !refused) left.push(f.as); keep(names); }
    done();
  }
  return { places: [...out.values()], loose, left, served, wide };
}
/** The places, each once; whether the text says more than a list of places; and the entries of a list that name no place. */
export function readAreas(text: string | null | undefined): { places: string[]; loose: boolean; left: string[] } { const { places, loose, left } = parse(text); return { places, loose, left }; }
export const placesIn = (text: string | null | undefined, max = 60) => readAreas(text).places.slice(0, max);
/** Places as keyword research uses them. When a text says the whole country is served, only the places it gives as served count beside it: an address (“India, based in Pune”) doesn't make every other city another one. */
const used = (r: Read) => { const own = r.places.filter((p) => r.served.has(normKw(p))), whole = !!r.wide || own.some((p) => /^(?:india|bharat)$/i.test(p)); return whole && !own.some(inIndia) ? own : r.places; };
/** The places a new service starts with. */
export const startAreas = (text: string | null | undefined, max = 60) => used(parse(text)).slice(0, max);
/** “Pan India” and “Worldwide” are entries of a list like any place. */
const CATCH_ALL = /^(?:(?:pan|all|all over|across|whole|whole of|entire|throughout|anywhere in|rest of) (?:the )?)?(?:india|bharat|country|world)$|^(?:nationwide|worldwide|national|international|global|everywhere|anywhere)$/;
/** One entry that is a place by itself, also a name such as “Zone5”; anything else is a piece of a text. */
const plainEntry = (x: string) => CATCH_ALL.test(normKw(x).replace(/-/g, " ")) || /^\p{L}+\d+$/u.test(x.trim()) || !readAreas(x).loose;
/** A client's “Areas served” as it was typed when it is a list, or the places in it when it is a text. */
export function areasServed(text: string | null | undefined): { areas: string[]; typed: boolean } {
  const list = splitList(text, 60); if (list.every(plainEntry)) return { areas: list, typed: true };
  const r = parse(text), places = used(r); return { areas: [...places, ...(r.wide && !(r.wide === "Nationwide" && places.some((p) => /^(?:india|bharat)$/i.test(p))) ? [r.wide] : [])], typed: false };
}
/** A service's own areas, the same way. Some were saved as pieces of a sentence: they are read together, as the text they came from. */
export const ownAreas = (areas: string[]): string[] => (areas.every(plainEntry) ? areas : [...new Set([...areas.filter((a) => plainEntry(a) && (/^\p{Lu}/u.test(a) && !/\s\p{Ll}/u.test(a))), ...areasServed(areas.join(", ")).areas])]);
/** Services with the areas they are searched in. “Nationwide”, when it is only read from a text, is no place to search for. */
export const withAreas = <T extends { areas: string[] }>(services: T[]): T[] => services.map((s) => { const areas = ownAreas(s.areas); return { ...s, areas: areas === s.areas ? areas : areas.filter((a) => !/^(?:nation|world)wide$/i.test(a)) }; });
/** All areas of a client for keyword research: its services' own and the profile's. `typed` holds them as saved. */
export function clientAreas(markets: string | null | undefined, services: { areas: string[] }[]): { areas: string[]; typed: string[] } {
  return { areas: [...new Set([...services.flatMap((s) => ownAreas(s.areas)), ...areasServed(markets).areas])], typed: [...new Set([...services.flatMap((s) => s.areas), ...splitList(markets, 60)])] };
}
const some = (l: string[], n: number) => `${l.slice(0, n).join(", ")}${l.length > n ? ` and ${l.length - n} more` : ""}`;
/** What was read, for a person to check before it is saved. */
export const areasSay = (r: { places: string[]; left: string[] }) => `Areas served: ${r.places.length ? some(r.places, 15) : "none yet"}.${r.left.length ? ` Left out, because they don't read as a place: ${some(r.left, 5)}.` : ""}`;
