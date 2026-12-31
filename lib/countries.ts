/** Every country as Search Console writes it (three letters, lower case) next to its two-letter code; names come from the runtime. Pure. */
const PAIRS = "abwAW afgAF agoAO aiaAI alaAX albAL andAD areAE argAR armAM asmAS ataAQ atfTF atgAG ausAU autAT azeAZ bdiBI belBE benBJ besBQ bfaBF bgdBD bgrBG bhrBH bhsBS bihBA blmBL blrBY blzBZ bmuBM bolBO braBR brbBB brnBN btnBT bvtBV bwaBW cafCF canCA cckCC cheCH chlCL chnCN civCI cmrCM codCD cogCG cokCK colCO comKM cpvCV criCR cubCU cuwCW cxrCX cymKY cypCY czeCZ deuDE djiDJ dmaDM dnkDK domDO dzaDZ ecuEC egyEG eriER eshEH espES estEE ethET finFI fjiFJ flkFK fraFR froFO fsmFM gabGA gbrGB geoGE ggyGG ghaGH gibGI ginGN glpGP gmbGM gnbGW gnqGQ grcGR grdGD grlGL gtmGT gufGF gumGU guyGY hkgHK hmdHM hndHN hrvHR htiHT hunHU idnID imnIM indIN iotIO irlIE irnIR irqIQ islIS isrIL itaIT jamJM jeyJE jorJO jpnJP kazKZ kenKE kgzKG khmKH kirKI knaKN korKR kwtKW laoLA lbnLB lbrLR lbyLY lcaLC lieLI lkaLK lsoLS ltuLT luxLU lvaLV macMO mafMF marMA mcoMC mdaMD mdgMG mdvMV mexMX mhlMH mkdMK mliML mltMT mmrMM mneME mngMN mnpMP mozMZ mrtMR msrMS mtqMQ musMU mwiMW mysMY mytYT namNA nclNC nerNE nfkNF ngaNG nicNI niuNU nldNL norNO nplNP nruNR nzlNZ omnOM pakPK panPA pcnPN perPE phlPH plwPW pngPG polPL priPR prkKP prtPT pryPY psePS pyfPF qatQA reuRE rouRO rusRU rwaRW sauSA sdnSD senSN sgpSG sgsGS shnSH sjmSJ slbSB sleSL slvSV smrSM somSO spmPM srbRS ssdSS stpST surSR svkSK svnSI sweSE swzSZ sxmSX sycSC syrSY tcaTC tcdTD tgoTG thaTH tjkTJ tklTK tkmTM tlsTL tonTO ttoTT tunTN turTR tuvTV twnTW tzaTZ ugaUG ukrUA umiUM uryUY usaUS uzbUZ vatVA vctVC venVE vgbVG virVI vnmVN vutVU wlfWF wsmWS xkkXK yemYE zafZA zmbZM zweZW";
const TWO = new Map(PAIRS.split(" ").map((x) => [x.slice(0, 3), x.slice(3)]));
let names: Intl.DisplayNames | null = null;
/** Short names people use, for reading a text a person wrote. */
const ALSO: Record<string, string[]> = { usa: ["USA", "U.S.A.", "US", "U.S.", "America"], gbr: ["UK", "U.K.", "Great Britain", "Britain", "England", "Scotland", "Wales"], are: ["UAE", "U.A.E.", "Emirates"], sau: ["KSA"], ind: ["Bharat"], cze: ["Czech Republic"], tur: ["Turkey"] };
const SHORT: Record<string, string> = { are: "UAE", hkg: "Hong Kong", mac: "Macao" };

/** “ind” → “India”. An unknown code comes back in capitals. */
export function countryName(code: string): string {
  const c = code.toLowerCase(), two = TWO.get(c);
  if (SHORT[c] || !two) return SHORT[c] ?? code.toUpperCase();
  names ??= new Intl.DisplayNames(["en"], { type: "region" });
  return names.of(two) ?? code.toUpperCase();
}
/** A two- or three-letter code or a country's name → Search Console's code; null when it isn't a country. */
export function countryOf(input: string | null | undefined): string | null {
  const v = (input ?? "").trim(), low = v.toLowerCase();
  if (!v) return null;
  if (TWO.has(low)) return low;
  for (const [three, two] of TWO) if (two.toLowerCase() === low || countryName(three).toLowerCase() === low || ALSO[three]?.some((a) => a.toLowerCase() === low)) return three;
  return null;
}
let words: { code: string; re: RegExp }[] | null = null;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Every mention of a country in a text, in the order written: its code, where it stands and the name as typed. */
export function countryHits(text: string): { code: string; at: number; name: string }[] {
  let t = text;
  // Longest names first, so a name inside a longer one (Guinea in Papua New Guinea) is never read on its own.
  words ??= [...TWO.keys()].flatMap((code) => [...new Set([countryName(code), ...(ALSO[code] ?? [])])].map((n) => ({ code, n })))
    .sort((a, b) => b.n.length - a.n.length).map(({ code, n }) => ({ code, re: new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, n.length <= 4 && n === n.toUpperCase() ? "gu" : "giu") }));
  const hits: { code: string; at: number; name: string }[] = [];
  for (const { code, re } of words) t = t.replace(re, (m, at: number) => { hits.push({ code, at, name: m }); return "\u0001".repeat(m.length); });
  return hits.sort((a, b) => a.at - b.at);
}
/** The countries a text names, in the order written. A country after “no”, “not”, “except” or “excluding” is left out. */
export function countriesIn(text: string | null | undefined): string[] {
  const t = text ?? "";
  if (!t.trim()) return [];
  const blocked = (at: number) => /\b(no|not|never|except|excluding|without)\b[^.;,\n]*$/i.test(t.slice(0, at));
  return [...new Set(countryHits(t).filter((h) => !blocked(h.at)).map((h) => h.code))];
}
