import { changeView, type Seg } from "@/lib/onpage/change-view";

const show = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "");
function Words({ segs, side, cut }: { segs: Seg[]; side: "now" | "new"; cut: boolean }) {
  return <p className="whitespace-pre-line">{cut && "… "}{segs.map((s, n) => {
    const cls = [s.mark ? `change-mark is-${side}` : "", s.href ? "change-link" : "", s.strong ? "font-semibold" : "", s.em ? "italic" : ""].filter(Boolean).join(" ");
    return s.mark ? <mark key={n} className={cls}>{s.text}</mark> : cls ? <span key={n} className={cls}>{s.text}</span> : s.text;
  })}{cut && " …"}</p>;
}

/** Now and new (or before and after), side by side. Marks what the words alone don't show: a new link and the address it opens, a changed address, bold. */
export function ChangePair({ label, before, after, sides = ["Now", "New"] }: { label: string; before: string; after: string; sides?: [string, string] }) {
  const v = changeView(before, after);
  return <div>
    <div className="change-label">{label}{v.cut && <span> · only the sentence that changes</span>}</div>
    <div className="grid gap-2 md:grid-cols-2">
      <div className="change-box"><div className="change-side">{sides[0]}</div><Words segs={v.now} side="now" cut={v.cut} /></div>
      <div className="change-box is-new"><div className="change-side">{sides[1]}</div><Words segs={v.next} side="new" cut={v.cut} />
        {v.notes.length > 0 && <ul className="change-notes">{v.notes.map((n, i) => <li key={i}>
          {n.kind === "format" ? <>“{n.words}” is {n.look}</>
            : n.kind === "link-removed" ? <>“{n.words}” no longer opens <span className="break-all">{show(n.was!)}</span></>
            : <>“{n.words}” opens <a href={n.href} target="_blank" rel="noreferrer" className="link break-all">{show(n.href!)}</a>{n.was && <span className="break-all"> instead of {show(n.was)}</span>}</>}
        </li>)}</ul>}
        {v.sameText && !v.notes.length && <p className="change-notes">Only hidden page code changes. The words and links stay the same.</p>}
      </div>
    </div>
  </div>;
}
