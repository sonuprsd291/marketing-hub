import { hideName } from "./mcp-local-rules";

/**
 * Who a reply to a review speaks to. It can spell the customer's name another way than their Google account does, so this goes by how a reply greets someone.
 * A name is told by its capitals: "thank you Asha", not "thank you all". In doubt a word is hidden, because a customer's name must not leave the Hub.
 */
const HINDI = "नमस्ते|नमस्कार|प्रिय|आदरणीय|धन्यवाद|शुक्रिया";
const HELLO = `[Dd]ear|[Rr]espected|[Hh]i|[Hh]ello|[Hh]ey|[Gg]ood (?:[Mm]orning|[Aa]fternoon|[Ee]vening)|[Nn]amaste|[Nn]amaskar|[Ss]hukriya|[Dd]hanya[vw]a+d|${HINDI}`;
const THANKS = "[Tt]hank(?:s| [Yy]ou)(?: (?:[Ss]o|[Vv]ery) [Mm]uch| a lot| again)?", POLITE = "Mr|Mrs|Ms|Dr|Prof|Shri|Smt|[Dd]ear|[Ss]ir|[Mm]adam|[Vv]alued|[Cc]ustomer|[Gg]uest|and|&";
/** Words that are no name, though they can have a capital in the same place: "Thank you For your review", "Thank you, Team Acme", "Wow, thank you". */
const OTHER = String.raw`Thanks?|I(?=['’]|\s\p{Ll})|We|Our|Your|You|It|This|That|The|To|For|From|With|At|As|If|So|Very|Again|All|Also|Everyone|Team|Please|Kindly|Visit|Come|See|Have|Keep|Stay|Take|Do|God|Always|Looking|Glad|Hope|Wish|Sorry|Best|Warm|Kind|Regards|Greetings|Welcome|Congratulations|Yes|Wow|Oh|Great|Wonderful|Amazing|Awesome`;
/** The name after one of these and a comma is not the customer's: "our engineer, Vik", "Regards, Acme". */
const NOT_THEM = "engineer|technician|manager|colleague|owner|founder|expert|specialist|executive|doctor|member|team|[Rr]egards|[Ww]ishes";

const SPACE = String.raw`[^\S\n]`, SOFT = String.raw`\p{Zs}\t\p{S}\p{M}\p{Cf}`; // SOFT: spaces and emoji, "Hi 👋 Asha"
const WORD = String.raw`(?:\[name\]|(?!(?:${HELLO}|${POLITE}|${OTHER})\b)\p{Lu}[\p{L}\p{M}'’-]*)`;
// Something always stands between two words of a name: a space, "and", or a dot as in "K.Rao" and "Mohd. Asif". Without that, a long word in capitals can be split in so many ways that the Hub hangs.
const NAME = String.raw`${WORD}(?:(?:${SPACE}+(?:(?:and|&)${SPACE}+)?|[./](?=\p{Lu})|(?<=(?<!\p{L})(?:\p{Lu}|Mohd|Md|Kr|Sk))\.${SPACE}+)${WORD}){0,7}`;
const TITLE = String.raw`(?:(?:${POLITE})(?:\.${SPACE}*|${SPACE}+)){0,4}`, JI = String.raw`(?:${SPACE}+(?:ji|jee|bhai|bhaiya|didi|sahab|garu|जी|[Ss]ir|[Mm]a[’']?am|[Mm]adam|(?:and|&) (?:family|team)))?${SPACE}*`, LAST = String.raw`[.:!?…\n\p{S}]|$`;
const HINDI_WORD = String.raw`(?!(?:${HINDI})(?![\p{L}\p{M}]))[\p{L}\p{M}]+`;

/** What stands before a name and after it. Looked up only where a name can start, or a reply with a lot of spaces takes long. */
const SPOKEN_TO = [
  // "Dear Asha Rao, …", "Thank you Asha ji …"
  [String.raw`(?<!\p{L})(?:(?:${HELLO})[${SOFT}]+|${THANKS}[${SOFT},]+)`, ""],
  // "Hello, Asha!", "Thank you for choosing Acme, Asha, …", "Sorry about this, Asha."
  [String.raw`(?:(?<!\p{L})(?:${HELLO})(?: \p{Ll}+)?|(?:[Tt]hank|[Ss]orry|[Aa]ppreciat|[Aa]pologi)[^,.!?…\n]*)(?<!${NOT_THEM}),[${SOFT}]*`, `${JI}(?:[,;–—-]|${LAST})`],
  // "We’re so glad you liked it, Asha!" The word before the comma has no capital: "Old Town, Northside." is a place.
  [String.raw`\s\p{Ll}[^\s,.!?…]*(?<!${NOT_THEM}),[${SOFT}]*`, `${JI}(?:${LAST})`],
  // "Asha ji, thank you …"
  [String.raw`(?:^|[.!?…\n])[^\p{L}\[]*`, String.raw`${JI},\s*(?:\p{L}[^\s,.!?…]*\s+){0,4}(?:[Tt]hank|[Ss]orry|[Ss]hukriya|[Dd]hanya|${HINDI})`],
].map(([before, after]) => new RegExp(String.raw`(?=[\p{Lu}\[])(?<=${before}${TITLE})${NAME}(?=${after})`, "gu"));
// "नमस्ते राहुल शर्मा जी, …" Hindi has no capitals: one or two words before जी, at the start, after a greeting or after a comma or full stop.
SPOKEN_TO.push(new RegExp(String.raw`(?=\p{L})(?<=(?:^|[,.!?।…\n]|${HINDI})[${SOFT}]*)${HINDI_WORD}(?:${SPACE}+${HINDI_WORD})?(?=${SPACE}+जी(?![\p{L}\p{M}]))`, "gu"));
/** The name a reply opens with. */
const OPENING = new RegExp(String.raw`^[^\p{L}\[]*(?:${HELLO}|${THANKS})[${SOFT},]+${TITLE}(${NAME})`, "u");

/** A reply to a review without the customer's name, however it spells it. The name it opens with is hidden in the rest of it too. */
export function namelessReply(reply: string, reviewer: string | null): string {
  const text = hideName(reply, reviewer), opening = OPENING.exec(text)?.[1].match(/\p{Lu}[\p{L}\p{M}'’-]+/gu)?.join(" ") ?? null;
  return hideName(SPOKEN_TO.reduce((t, r) => t.replace(r, "[name]"), text), opening);
}
