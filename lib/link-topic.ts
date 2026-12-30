/** What a sentence is about, before a link to a sales page goes in it. Pure: no server imports. */
/** Bans, warnings and recalls. A product link next to these reads badly, or is wrong. */
const BAN = /(?<![\p{L}\p{N}])(ban(s|ned|ning)?|prohibit(s|ed|ion|ing)?|outlaw(s|ed)?|illegal|unlawful|not (allowed|permitted)|restrict(s|ed|ions?)|phas(e|es|ed|ing) out|recall(s|ed)?|warn(s|ed|ings?)?|unsafe|dangerous|hazardous|contaminat(ed|ion)|carcinogen(s|ic)?|penalt(y|ies)|fined|seized|counterfeit|lawsuits?|(do not|don['’]t|never|avoid|stop) (use|using|buy|buying|drink|drinking|sell|selling)|प्रतिबंध(ित)?|प्रतिबन्ध(ित)?|चेतावनी|बैन|ज़ब्त|जब्त)(?![\p{L}\p{N}\p{M}])/iu;
export const aboutBan = (sentence: string) => BAN.test(sentence);

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Sites and tools written as one joined name that say nothing about whose product it is. */
const EVERYDAY = new Set("youtube linkedin whatsapp facebook tiktok javascript wordpress paypal github iphone ipad ebay".split(" "));
const PLACES = new Set("india world today country city earth nature year month week company customer brand state planet".split(" "));

/** Finds another brand's name in some text. `own` = the client's name, `products` = names and phrases of its pages; `others` = brands known to the Hub. */
export function brandFinder(own: string[], products: string[] = [], others: string[] = [], rival: (text: string) => boolean = () => false) {
  const mine = own.map(squash).filter((x) => x.length > 2), sold = products.map(squash), isMine = (name: string) => { const n = squash(name); return mine.some((m) => m === n || (n.length > 4 && m.includes(n)) || (m.length > 4 && n.includes(m))) || sold.some((p) => p === n || (n.length > 4 && p.includes(n))); };
  const known = others.filter((o) => squash(o).length >= 5 && !isMine(o)).map((o) => ({ name: o, flat: squash(o), re: new RegExp(`(?<![\\p{L}\\p{N}])${o.trim().split(/[\s-]+/).map(esc).join("[\\s-]?")}(?![\\p{L}\\p{N}])`, "u") }));
  const named = (text: string): string | null => {
    // Exact capitals only: "not a PET bottle" is not the brand Not A Pet Bottle.
    const k = known.find((x) => x.re.test(text)); if (k) return k.name;
    for (const m of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}\p{Ll}+(?:\p{Lu}\p{Ll}*)+(?![\p{L}\p{N}])/gu)) if (!EVERYDAY.has(m[0].toLowerCase()) && !isMine(m[0])) return m[0];
    return null;
  };
  return {
    /** Another brand the sentence names, or whose product the words belong to ("Acme's paper bottles"). */
    inSentence(sentence: string, words: string): string | null {
      const n = named(sentence); if (n) return n;
      const m = new RegExp(`(\\p{Lu}[\\p{L}\\p{N}&-]+)['’]s? (?:[\\p{L}\\p{N}-]+ ){0,3}${words.trim().split(/\s+/).map(esc).join("\\s+")}`, "u").exec(sentence);
      if (m && !PLACES.has(m[1].toLowerCase()) && !isMine(m[1])) return m[1];
      return rival(sentence) ? "a competitor" : null;
    },
    /** The brand a whole page is about, from its address, title and main heading. */
    ofPage(url: string, title: string): string | null {
      const n = named(title); if (n) return n;
      let path = url; try { path = decodeURIComponent(new URL(url).pathname); } catch { /* keep as written */ }
      return known.find((x) => path.toLowerCase().split(/[/-]/).includes(x.flat))?.name ?? null;
    },
  };
}
export type BrandFinder = ReturnType<typeof brandFinder>;
