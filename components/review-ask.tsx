"use client";
import { useState } from "react";
import { MessageCircle, Download, Printer } from "lucide-react";
import { askMessage, askProblems, whatsappShare, type AskLang } from "@/lib/review-rules";
import { CopyText } from "./channel-tools";

/** Review link + the message the client sends to every customer, with a live policy check on any edit. */
export function ReviewAsk({ link, business, qrSvg, posterHref }: { link: string; business: string; qrSvg: string | null; posterHref: string | null }) {
  const [lang, setLang] = useState<AskLang>("en");
  const [text, setText] = useState(() => askMessage(business, link, "en"));
  const problems = askProblems(text);
  const missingLink = !text.includes(link);
  const pick = (l: AskLang) => { setLang(l); setText(askMessage(business, link, l)); };
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
      <div className="space-y-4">
        <div>
          <p className="local-step">Review link</p>
          <div className="flex flex-wrap items-center gap-2">
            <a href={link} target="_blank" rel="noreferrer" className="link break-all text-sm">{link}</a>
            <CopyText text={link} label="Copy link" />
          </div>
        </div>
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="local-step mb-0!">Message</p>
            <div className="panes" role="group" aria-label="Language">
              {(["en", "hi"] as const).map((l) => <button key={l} type="button" onClick={() => pick(l)} aria-pressed={lang === l} >{l === "en" ? "English" : "हिन्दी"}</button>)}
            </div>
          </div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={1000} className="input" aria-label="Review request message" />
          <small className="field-note">Replace {"{name}"} with the customer&apos;s name.</small>
          {problems.length > 0 && <ul className="mt-2 space-y-1 rounded-lg bg-red-50 p-2 text-xs text-red-800" role="alert">{problems.map((p) => <li key={p}>⚠ {p}</li>)}</ul>}
          {missingLink && <p className="mt-2 text-xs text-amber-700">The message no longer contains the review link.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {problems.length === 0 && !missingLink
              ? <a href={whatsappShare(text)} target="_blank" rel="noreferrer" className="btn-primary btn-sm"><MessageCircle size={14} /> Send on WhatsApp</a>
              : <span className="btn btn-sm cursor-not-allowed opacity-50" aria-disabled="true"><MessageCircle size={12} /> Send on WhatsApp</span>}
            <CopyText text={text} label="Copy message" />
          </div>
          <p className="mt-2 text-xs text-slate-500">Ask everyone, not only happy customers, and never offer anything in return: Google can suspend the profile.</p>
        </div>
      </div>
      {qrSvg && <div className="flex flex-col items-center gap-2">
        <div className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg }} aria-label="QR code for the review link" role="img" />
        <a href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`} download="google-review-qr.svg" className="btn btn-sm"><Download size={14} /> Download QR code</a>
        {posterHref && <a href={posterHref} target="_blank" rel="noreferrer" className="btn btn-sm"><Printer size={14} /> Print a poster</a>}
      </div>}
    </div>
  );
}
