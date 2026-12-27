import { escapeHtml } from "./html";
import type { AskLang } from "./review-rules";

/** Neutral on purpose: Google bans asking only happy customers, asking for five stars, and rewards for reviews. */
export const POSTER: Record<AskLang, { head: string; line: string; steps: string[] }> = {
  en: { head: "How was your visit?", line: "Tell others about it on Google", steps: ["Open your phone camera", "Point it at the code", "Write what you think"] },
  hi: { head: "आपका अनुभव कैसा रहा?", line: "Google पर अपनी राय लिखें", steps: ["फ़ोन का कैमरा खोलें", "कोड पर कैमरा रखें", "अपनी राय लिखें"] },
};

/** One A4 page per branch, printed from the browser. `qr` is an SVG made by the Hub. */
export function posterHtml(o: { business: string; place: string | null; qr: string; lang: AskLang; otherLangHref: string }) {
  const t = POSTER[o.lang];
  return `<!doctype html><html lang="${o.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${escapeHtml(o.business)} review poster</title><style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;background:#e2e8f0;font-family:system-ui,"Noto Sans Devanagari","Nirmala UI",sans-serif;color:#0f172a}
.bar{display:flex;gap:12px;justify-content:center;align-items:center;padding:16px}.bar button,.bar a{font:600 15px system-ui;padding:10px 18px;border-radius:10px;border:1px solid #2563eb;background:#2563eb;color:#fff;text-decoration:none;cursor:pointer}.bar a{background:#fff;color:#1d4ed8}
.page{width:210mm;max-width:100%;min-height:296mm;margin:0 auto;background:#fff;padding:24mm 18mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center}
.name{font-size:26px;font-weight:700;margin:0}.place{font-size:18px;color:#475569;margin:6px 0 0}h1{font-size:54px;line-height:1.1;margin:0 0 14px;font-weight:800}.line{font-size:26px;margin:0;color:#334155}
.qr{width:100mm;max-width:80%;margin:12mm auto}.qr svg{display:block;width:100%;height:auto}ol{list-style:none;padding:0;margin:0;display:flex;gap:10mm;justify-content:center;flex-wrap:wrap}li{font-size:18px;max-width:46mm}li b{display:block;font-size:22px;color:#2563eb;margin-bottom:4px}
@media print{.bar{display:none}body{background:#fff}.page{min-height:297mm;height:297mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>
<div class="bar"><button onclick="print()">Print or save as PDF</button><a href="${escapeHtml(o.otherLangHref)}">${o.lang === "en" ? "हिन्दी" : "English"}</a></div>
<main class="page"><header><p class="name">${escapeHtml(o.business)}</p>${o.place ? `<p class="place">${escapeHtml(o.place)}</p>` : ""}</header>
<section><h1>${t.head}</h1><p class="line">${t.line}</p><div class="qr" role="img" aria-label="QR code for the Google review page">${o.qr}</div></section>
<ol>${t.steps.map((s, i) => `<li><b>${i + 1}</b>${s}</li>`).join("")}</ol></main></body></html>`;
}
