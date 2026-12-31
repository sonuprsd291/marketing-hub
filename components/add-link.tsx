import { addLinkByHand } from "@/app/(app)/seo/link-actions/actions";
import { Can } from "./permissions";
import { Select } from "./select";
import { SubmitButton } from "./client-widgets";

const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
const Pages = ({ name, id, pages, value }: { name: string; id: string; pages: string[]; value?: string }) => <Select id={id} name={name} required searchable allowCustom searchPlaceholder="Search pages or paste an address" defaultValue={value ?? ""} menuLabel="Page" className="input w-full">
  <option value="">Choose a page</option>{value && !pages.includes(value) && <option value={value}>{path(value)}</option>}{pages.map((p) => <option key={p} value={p}>{path(p)}</option>)}
</Select>;

/** Add a link by hand: the words, the page they open, then Approvals. `source` = the page is already chosen. */
export function AddLink({ clientId, pages, source, words, target, back, open }: { clientId: string; pages: string[]; source?: string; words?: string; target?: string; back?: string; open?: boolean }) {
  return <Can permission="edit_content"><details id="add-link" open={open} className="acc is-card">
    <summary>Add a link by hand</summary>
    <form action={addLinkByHand} className="add-link">
      <input type="hidden" name="clientId" value={clientId} />{back && <input type="hidden" name="back" value={back} />}
      {source ? <input type="hidden" name="source" value={source} /> : <div><label htmlFor="link-source">On this page</label><Pages id="link-source" name="source" pages={pages} /></div>}
      <div><label htmlFor="link-words">Words to link</label><input id="link-words" name="words" defaultValue={words} required minLength={3} maxLength={100} className="input w-full" placeholder="As written on the page" /><small className="field-note">Copy them from the page exactly, 3 to 100 characters.</small></div>
      <div><label htmlFor="link-target">Page they open</label><Pages id="link-target" name="target" pages={source ? pages.filter((p) => p !== source) : pages} value={target} /></div>
      <SubmitButton className="btn-primary" pendingText="Checking the page…">Add this link</SubmitButton>
      <p>The Hub checks the words on the live page, then sends the link to Approvals.</p>
    </form>
  </details></Can>;
}
