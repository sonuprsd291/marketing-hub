"use client";
import { Select } from "@/components/select";
/**
 * Client login vault page. All encryption and decryption happens here, in the browser; the server actions
 * only ever receive encrypted data. Locks itself after 15 minutes without use and when the page is left.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, Lock, Eye, EyeOff, Copy, Plus, Pencil, Trash2, ExternalLink, Search, FolderPlus, ShieldCheck, History, Dices, Folder, Printer } from "lucide-react";
import { Card, Badge, Field } from "@/components/ui";
import { prettyDate } from "@/lib/dates";
import type { VaultState } from "@/lib/vault/vault-store";
import {
  createIdentity, unlock, changePassphrase, resetWithRecoveryKey, newFolderKey, wrapFolderKey, openFolderKey, sealEntry, openEntry,
  generatePassword, passphraseProblem, VaultLockedError, type Unlocked, type MemberRecord,
} from "@/lib/vault/vault-crypto";
import { ENTRY_TYPES, entryType, cleanFields, folderLabel, matches, EVENT_LABEL, LOCK_AFTER_MS, HIDE_AFTER_MS, CLEAR_CLIPBOARD_AFTER_MS, type VaultEvent } from "@/lib/vault/vault-rules";
import { setupVault, saveVaultPassphrase, addVaultFolder, saveVaultEntry, removeVaultEntry, recordVaultEvent } from "@/app/(app)/vault/actions";

type Member = NonNullable<VaultState["member"]>;
type Opened = { id: string; folderId: string; type: string; keyVersion: number; revision: number; updatedAt: string; fields: Record<string, string> | null };
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const asRecord = (m: Member): MemberRecord => ({ publicKey: m.publicKey, wrappedPrivateKey: m.wrappedPrivateKey, kdf: m.kdf, recoveryWrappedPrivateKey: m.recoveryWrappedPrivateKey });
const report = (action: VaultEvent, entryId: string | null = null) => { void recordVaultEvent({ action, entryId }).catch(() => {}); };

export function VaultApp({ userId, state }: { userId: string; state: VaultState }) {
  const [me, setMe] = useState<Unlocked | null>(null);
  const lock = useCallback(() => setMe(null), []);
  // Auto-lock: 15 minutes without a key press, click or scroll, and whenever the page is left or hidden in the back/forward cache.
  useEffect(() => {
    if (!me) return;
    let timer = setTimeout(lock, LOCK_AFTER_MS);
    const touch = () => { clearTimeout(timer); timer = setTimeout(lock, LOCK_AFTER_MS); };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    window.addEventListener("pagehide", lock);
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, touch)); window.removeEventListener("pagehide", lock); };
  }, [me, lock]);

  if (!state.member) return <Setup userId={userId} onDone={setMe} />;
  if (!me) return <UnlockForm userId={userId} member={state.member} onUnlock={setMe} />;
  return <OpenVault me={me} state={state} member={state.member} onLock={lock} />;
}

// ---------- first-time setup and recovery kit ----------
function Setup({ userId, onDone }: { userId: string; onDone: (u: Unlocked) => void }) {
  const [pass, setPass] = useState(""); const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Awaited<ReturnType<typeof createIdentity>> | null>(null);
  const [saved, setSaved] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    const problem = passphraseProblem(pass) ?? (pass !== confirm ? "The two passphrases don't match." : null);
    if (problem) return setError(problem);
    setBusy(true);
    try { setMade(await createIdentity(userId, pass)); setPass(""); setConfirm(""); } catch (err) { setError(message(err, "Couldn't create the vault keys in this browser.")); } finally { setBusy(false); }
  }
  async function finish() {
    if (!made) return; setBusy(true); setError(null);
    try { const r = await setupVault(made.record); if (!r.ok) throw new Error(r.error); onDone(made.unlocked); }
    catch (err) { setError(message(err, "Couldn't save the vault. Try again.")); } finally { setBusy(false); }
  }
  if (made) return <Card title="Save your recovery key">
    <div className="max-w-2xl space-y-4 text-sm text-slate-600">
      <p>If you forget your vault passphrase, this key is the only way back in. Nobody else can reset it, including the Hub. It is shown once and is not stored anywhere.</p>
      <p className="select-all rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-base tracking-wide text-slate-900 ">{made.recoveryKey.split("-").map((g, i) => <span key={i}>{i > 0 && <>-<wbr /></>}{g}</span>)}</p>
      <p>Print it or write it down and keep it somewhere safe away from this computer, such as a locked drawer. Don&apos;t save it in email, chat or a document.</p>
      <button type="button" className="btn" onClick={() => printKey(made.recoveryKey)}><Printer size={15} /> Print recovery key</button>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> <span>I&apos;ve printed or written down the recovery key and put it somewhere safe.</span></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button type="button" className="btn btn-primary" disabled={!saved || busy} onClick={finish}>{busy ? "Saving…" : "Finish setup"}</button>
    </div>
  </Card>;
  return <Card title="Set up your vault">
    <form onSubmit={create} className="max-w-xl space-y-4 text-sm">
      <p className="text-slate-600">Choose a vault passphrase. It is separate from your Hub password and never leaves this browser, so the Hub can&apos;t reset it. A few unrelated words work well, for example &quot;lamp river cotton seventy&quot;.</p>
      <Field label="Vault passphrase" hint="At least 14 characters."><input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
      <Field label="Type it again" hint="The same passphrase."><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? "Creating keys…" : "Create vault"}</button>
    </form>
  </Card>;
}

function printKey(key: string) {
  const w = window.open("", "_blank", "width=640,height=480"); if (!w) return;
  const doc = w.document; doc.title = "Client logins: recovery key";
  const p = (text: string, style = "") => { const el = doc.createElement("p"); el.textContent = text; el.setAttribute("style", style); doc.body.appendChild(el); };
  p("DBS Marketing Hub · Client logins recovery key", "font:600 16px sans-serif");
  p(key, "font:20px monospace;letter-spacing:1px;word-break:break-all");
  p(`Printed ${new Date().toLocaleDateString()}. Keep this offline. Anyone with this key and access to the Hub can open the vault.`, "font:13px sans-serif");
  w.focus(); w.print(); w.close();
}

// ---------- unlock and recovery ----------
function UnlockForm({ userId, member, onUnlock }: { userId: string; member: Member; onUnlock: (u: Unlocked) => void }) {
  const [mode, setMode] = useState<"pass" | "recover">("pass");
  const [pass, setPass] = useState(""); const [recovery, setRecovery] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function open(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { const u = await unlock(asRecord(member), userId, pass); setPass(""); report("unlock"); onUnlock(u); }
    catch (err) { if (err instanceof VaultLockedError) report("unlock_failed"); setError(message(err, "Couldn't unlock the vault.")); } finally { setBusy(false); }
  }
  async function recover(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    const problem = passphraseProblem(next) ?? (next !== confirm ? "The two new passphrases don't match." : null);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const wrap = await resetWithRecoveryKey(asRecord(member), userId, recovery, next);
      const r = await saveVaultPassphrase({ previous: member.wrappedPrivateKey, ...wrap, viaRecovery: true }); if (!r.ok) throw new Error(r.error);
      const u = await unlock({ ...asRecord(member), ...wrap }, userId, next);
      setRecovery(""); setNext(""); setConfirm(""); onUnlock(u);
    } catch (err) { if (err instanceof VaultLockedError) report("unlock_failed"); setError(message(err, "Couldn't reset the passphrase.")); } finally { setBusy(false); }
  }
  if (mode === "recover") return <Card title="Reset your passphrase with the recovery key">
    <form onSubmit={recover} className="max-w-xl space-y-4 text-sm">
      <Field label="Recovery key" hint="From the printed recovery kit. Dashes and spaces don't matter."><textarea className="input font-mono" rows={2} autoComplete="off" spellCheck={false} value={recovery} onChange={(e) => setRecovery(e.target.value)} /></Field>
      <Field label="New vault passphrase" hint="At least 14 characters."><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <Field label="Type it again" hint="The same passphrase."><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex gap-2"><button className="btn btn-primary" disabled={busy}>{busy ? "Checking…" : "Reset passphrase and unlock"}</button><button type="button" className="btn" onClick={() => { setMode("pass"); setError(null); }}>Back</button></div>
    </form>
  </Card>;
  return <Card title={<span className="inline-flex items-center gap-2"><Lock size={15} /> The vault is locked</span>}>
    <form onSubmit={open} className="max-w-md space-y-4 text-sm">
      <Field label="Vault passphrase" hint="The one chosen for the vault, not your Hub password."><input className="input" type="password" autoComplete="off" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={busy || !pass}>{busy ? "Unlocking…" : "Unlock"}</button><button type="button" className="text-indigo-600 hover:underline" onClick={() => { setMode("recover"); setError(null); }}>Forgot your passphrase?</button></div>
    </form>
  </Card>;
}

// ---------- the unlocked vault ----------
function OpenVault({ me, state, member, onLock }: { me: Unlocked; state: VaultState; member: Member; onLock: () => void }) {
  const [keys, setKeys] = useState<Record<string, CryptoKey | null>>({});
  const [opened, setOpened] = useState<Opened[] | null>(null);
  const [folder, setFolder] = useState<string | "all">("all");
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState<null | "folder" | "passphrase" | "activity" | { entry: Opened | null }>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Open every folder key, then every entry, whenever the stored data changes.
  useEffect(() => {
    let live = true;
    (async () => {
      const k: Record<string, CryptoKey | null> = {};
      await Promise.all(state.folders.map(async (f) => { k[f.id] = await openFolderKey(me, f.wrappedKey, { folderId: f.id, userId: me.userId, version: f.keyVersion }).catch(() => null); }));
      const list = await Promise.all(state.entries.map(async (e): Promise<Opened> => {
        const key = k[e.folderId];
        const fields = key ? await openEntry(key, { entryId: e.id, folderId: e.folderId, version: e.keyVersion }, e).catch(() => null) : null;
        return { id: e.id, folderId: e.folderId, type: e.type, keyVersion: e.keyVersion, revision: e.revision, updatedAt: e.updatedAt, fields };
      }));
      if (live) { setKeys(k); setOpened(list); }
    })();
    return () => { live = false; };
  }, [me, state.folders, state.entries]);

  const folderName = useMemo(() => Object.fromEntries(state.folders.map((f) => [f.id, folderLabel(f)])), [state.folders]);
  const shown = (opened ?? []).filter((e) => (q.trim() ? true : folder === "all" || e.folderId === folder) && (!e.fields || matches(q, { fields: e.fields, folder: folderName[e.folderId] ?? "" })));
  const count = (id: string) => (opened ?? []).filter((e) => e.folderId === id).length;
  const done = (text: string) => { setPanel(null); setNotice(text); };

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-[240px] flex-1"><span className="sr-only">Search all logins</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className="input" style={{ paddingLeft: 36 }} placeholder="Search name, site or username" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></label>
      <button className="btn btn-primary" disabled={!state.folders.length} title={state.folders.length ? undefined : "Add a folder first"} onClick={() => setPanel({ entry: null })}><Plus size={15} /> Add login</button>
      <button className="btn" onClick={() => setPanel("folder")}><FolderPlus size={15} /> Add folder</button>
      <button className="btn" onClick={() => setPanel(panel === "activity" ? null : "activity")}><History size={15} /> Activity</button>
      <button className="btn" onClick={() => setPanel(panel === "passphrase" ? null : "passphrase")}><KeyRound size={15} /> Passphrase</button>
      <button className="btn" onClick={onLock}><Lock size={15} /> Lock</button>
    </div>
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</p>}
    {panel === "folder" && <FolderForm me={me} state={state} onDone={done} onCancel={() => setPanel(null)} />}
    {panel === "passphrase" && <PassphraseForm userId={me.userId} member={member} onDone={done} onCancel={() => setPanel(null)} />}
    {panel === "activity" && <Activity events={state.events} names={Object.fromEntries((opened ?? []).map((e) => [e.id, e.fields?.title ?? ""]))} folders={folderName} />}
    {panel && typeof panel === "object" && <EntryForm key={panel.entry?.id ?? "new"} entry={panel.entry} folders={state.folders.filter((f) => keys[f.id])} keys={keys} defaultFolder={folder === "all" ? state.folders[0]?.id : folder} onDone={done} onCancel={() => setPanel(null)} />}

    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <nav aria-label="Folders" className="space-y-1 text-sm">
        <FolderButton active={folder === "all" && !q} onClick={() => { setFolder("all"); setQ(""); }} label="All logins" n={opened?.length ?? 0} />
        {state.folders.map((f) => <FolderButton key={f.id} active={folder === f.id && !q} onClick={() => { setFolder(f.id); setQ(""); }} label={folderLabel(f)} n={count(f.id)} broken={!keys[f.id] && opened !== null} />)}
        {!state.folders.length && <p className="px-3 py-2 text-slate-500">No folders yet. Add one for each client.</p>}
      </nav>
      <div className="space-y-3">
        {opened === null ? <p className="text-sm text-slate-500">Opening your logins…</p>
          : shown.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">{q ? "No logins match that search." : state.folders.length ? "No logins in this folder yet." : "Start by adding a folder for a client, then add their logins."}</p>
          : shown.map((e) => <EntryCard key={e.id} entry={e} folder={folderName[e.folderId] ?? ""} showFolder={folder === "all" || Boolean(q)} onEdit={() => setPanel({ entry: e })} onDeleted={() => setNotice("Login deleted.")} />)}
      </div>
    </div>
    <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0" /> Encrypted in this browser before saving. The vault locks after 15 minutes without use. Claude, agents and the Hub&apos;s AI tools have no access to it.</p>
  </div>;
}

function FolderButton({ active, onClick, label, n, broken }: { active: boolean; onClick: () => void; label: string; n: number; broken?: boolean }) {
  return <button type="button" aria-current={active || undefined} onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left ${active ? "bg-indigo-50 font-semibold text-indigo-800" : "text-slate-700 hover:bg-slate-50"}`}>
    <Folder size={14} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{label}</span>{broken ? <Badge tone="red">Can&apos;t open</Badge> : <span className="text-xs text-slate-400">{n}</span>}
  </button>;
}

// ---------- one login ----------
function EntryCard({ entry, folder, showFolder, onEdit, onDeleted }: { entry: Opened; folder: string; showFolder: boolean; onEdit: () => void; onDeleted: () => void }) {
  const t = entryType(entry.type);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  if (!entry.fields) return <Card><p className="text-sm text-red-700">This login couldn&apos;t be opened with your key. It may have been changed outside the Hub.</p></Card>;
  const f = entry.fields;
  async function remove() {
    if (!window.confirm(`Delete "${f.title}"? This can't be undone.`)) return;
    setBusy(true); setError(null);
    try { const r = await removeVaultEntry({ id: entry.id, folderId: entry.folderId }); if (!r.ok) throw new Error(r.error); onDeleted(); } catch (err) { setError(message(err, "Couldn't delete it.")); } finally { setBusy(false); }
  }
  const masked = (kind: string) => kind === "secret" || (kind === "notes" && t.id === "note");
  return <section className="hub-card rounded-2xl border border-slate-200/80 bg-white p-4">
    <div className="flex flex-wrap items-start gap-2">
      <div className="min-w-0 flex-1"><h3 className="truncate font-semibold text-slate-900">{f.title}</h3><p className="text-xs text-slate-500">{t.label.split(" (")[0]}{showFolder && folder ? ` · ${folder}` : ""} · updated {prettyDate(entry.updatedAt)}</p></div>
      {t.sensitivity === "high" && <Badge tone="amber">High</Badge>}
      <button className="btn btn-sm" onClick={onEdit}><Pencil size={13} /> Edit</button>
      <button className="btn btn-sm btn-danger" disabled={busy} onClick={remove} aria-label={`Delete ${f.title}`}><Trash2 size={13} /></button>
    </div>
    <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[180px_1fr]">
      {t.fields.filter((d) => d.key !== "title" && f[d.key]).map((d) => <div key={d.key} className="contents">
        <dt className="text-slate-500">{d.label.split(" (")[0]}</dt>
        <dd className="min-w-0">{masked(d.kind) ? <Secret entryId={entry.id} value={f[d.key]} multiline={d.kind === "notes"} />
          : d.kind === "url" ? <span className="flex items-center gap-2"><span className="truncate">{f[d.key]}</span><a className="text-indigo-600" href={f[d.key]} target="_blank" rel="noopener noreferrer" aria-label="Open login page"><ExternalLink size={14} /></a></span>
          : d.kind === "notes" ? <p className="whitespace-pre-wrap text-slate-700">{f[d.key]}</p>
          : <span className="flex items-center gap-2"><span className="truncate">{f[d.key]}</span><CopyButton entryId={entry.id} value={f[d.key]} secret={false} /></span>}</dd>
      </div>)}
    </dl>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}

function Secret({ entryId, value, multiline }: { entryId: string; value: string; multiline?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { if (!shown) return; const t = setTimeout(() => setShown(false), HIDE_AFTER_MS); return () => clearTimeout(t); }, [shown]);
  return <span className="flex items-start gap-2">
    {shown ? <span className={`min-w-0 font-mono ${multiline ? "whitespace-pre-wrap" : "break-all"}`}>{value}</span> : <span aria-label="Hidden" className="tracking-widest text-slate-400">••••••••••</span>}
    <button type="button" className="text-indigo-600" aria-label={shown ? "Hide" : "Show for 20 seconds"} title={shown ? "Hide" : "Show for 20 seconds"} onClick={() => { if (!shown) report("reveal", entryId); setShown(!shown); }}>{shown ? <EyeOff size={14} /> : <Eye size={14} />}</button>
    {!multiline && <CopyButton entryId={entryId} value={value} secret />}
  </span>;
}

function CopyButton({ entryId, value, secret }: { entryId: string; value: string; secret: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); } catch { return; }
    setCopied(true); setTimeout(() => setCopied(false), 1500);
    if (!secret) return;
    report("copy", entryId);
    // Browsers don't always allow this; clear only if the clipboard still holds this secret.
    setTimeout(async () => { try { if ((await navigator.clipboard.readText()) === value) await navigator.clipboard.writeText(""); } catch { /* not allowed: leave it */ } }, CLEAR_CLIPBOARD_AFTER_MS);
  }
  return <button type="button" className="text-indigo-600" onClick={copy} aria-label="Copy" title={secret ? "Copy (cleared after 30 seconds where the browser allows)" : "Copy"}>{copied ? <span className="text-xs">Copied</span> : <Copy size={14} />}</button>;
}

// ---------- add or edit a login ----------
function EntryForm({ entry, folders, keys, defaultFolder, onDone, onCancel }: { entry: Opened | null; folders: VaultState["folders"]; keys: Record<string, CryptoKey | null>; defaultFolder?: string; onDone: (text: string) => void; onCancel: () => void }) {
  const [folderId, setFolderId] = useState(entry?.folderId ?? (folders.some((f) => f.id === defaultFolder) ? defaultFolder! : folders[0]?.id ?? ""));
  const [type, setType] = useState(entry?.type ?? "website");
  const [values, setValues] = useState<Record<string, string>>(entry?.fields ?? {});
  const [showSecrets, setShowSecrets] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const t = entryType(type);
  const set = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    const { fields, problem } = cleanFields(type, values); if (problem) return setError(problem);
    const folder = folders.find((f) => f.id === folderId); const key = keys[folderId];
    if (!folder || !key) return setError("Choose a folder you can open.");
    setBusy(true);
    try {
      const id = entry?.id ?? crypto.randomUUID();
      const sealed = await sealEntry(key, { entryId: id, folderId, version: folder.keyVersion }, fields);
      const r = await saveVaultEntry({ id, folderId, type, keyVersion: folder.keyVersion, ...sealed, revision: entry?.revision ?? null });
      if (!r.ok) throw new Error(r.error);
      onDone(entry ? "Login saved." : "Login added.");
    } catch (err) { setError(message(err, "Couldn't save the login.")); } finally { setBusy(false); }
  }
  return <Card title={entry ? "Edit login" : "Add a login"}>
    <form onSubmit={save} className="grid max-w-3xl gap-4 text-sm sm:grid-cols-2">
      <Field label="Folder">{entry ? <input className="input" disabled value={folderLabel(folders.find((f) => f.id === folderId) ?? { name: "" })} /> : <Select className="input" value={folderId} onChange={(e) => setFolderId(e.target.value)}>{folders.map((f) => <option key={f.id} value={f.id}>{folderLabel(f)}</option>)}</Select>}</Field>
      <Field label="Type" hint={t.hint}><Select className="input" value={type} onChange={(e) => setType(e.target.value)}>{ENTRY_TYPES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Field>
      {t.fields.map((d) => <div key={d.key} className={d.kind === "notes" || d.key === "title" ? "sm:col-span-2" : d.key === "password" ? "flex items-start gap-2" : ""}><div className="min-w-0 flex-1"><Field label={d.label} hint={d.hint}>
        {d.kind === "notes" ? <textarea className="input" rows={t.id === "note" ? 6 : 3} spellCheck={false} value={values[d.key] ?? ""} onChange={(e) => set(d.key, e.target.value)} />
          : d.kind === "secret" ? <input className="input font-mono" type={showSecrets ? "text" : "password"} autoComplete="new-password" spellCheck={false} value={values[d.key] ?? ""} onChange={(e) => set(d.key, e.target.value)} />
          : <input className="input" type={d.kind === "date" ? "date" : d.kind === "url" ? "url" : "text"} autoComplete="off" spellCheck={false} placeholder={d.placeholder} value={values[d.key] ?? ""} onChange={(e) => set(d.key, e.target.value)} />}
      </Field></div>{d.key === "password" && <button type="button" className="btn mt-[26px] shrink-0" title="Make a strong random password" onClick={() => { set("password", generatePassword(20)); setShowSecrets(true); }}><Dices size={14} /> Generate</button>}</div>)}
      <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={showSecrets} onChange={(e) => setShowSecrets(e.target.checked)} /> Show passwords while editing</label>
      {error && <p role="alert" className="text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2"><button className="btn btn-primary" disabled={busy}>{busy ? "Encrypting…" : "Save login"}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  </Card>;
}

// ---------- folders ----------
function FolderForm({ me, state, onDone, onCancel }: { me: Unlocked; state: VaultState; onDone: (text: string) => void; onCancel: () => void }) {
  const taken = new Set(state.folders.map((f) => f.clientId).filter(Boolean));
  const free = state.clients.filter((c) => !taken.has(c.id));
  const [clientId, setClientId] = useState(free[0]?.id ?? "");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function create(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    const label = clientId ? state.clients.find((c) => c.id === clientId)?.name ?? "" : name.trim();
    if (!label) return setError("Give the folder a name.");
    setBusy(true);
    const key = newFolderKey();
    try {
      const id = crypto.randomUUID();
      const wrappedKey = await wrapFolderKey(me.publicKey, key, { folderId: id, userId: me.userId, version: 1 });
      const r = await addVaultFolder({ id, clientId: clientId || null, name: label, wrappedKey }); if (!r.ok) throw new Error(r.error);
      onDone(`Folder "${label}" added.`);
    } catch (err) { setError(message(err, "Couldn't add the folder.")); } finally { key.fill(0); setBusy(false); }
  }
  return <Card title="Add a folder">
    <form onSubmit={create} className="grid max-w-2xl gap-4 text-sm sm:grid-cols-2">
      <Field label="Client" hint="One folder per client. Pick “Other” for the agency's own logins."><Select className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="">Other (not a client)</option></Select></Field>
      {!clientId && <Field label="Folder name" hint="A short name, up to 120 characters."><input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Agency accounts" /></Field>}
      {error && <p role="alert" className="text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2"><button className="btn btn-primary" disabled={busy}>{busy ? "Adding…" : "Add folder"}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  </Card>;
}

// ---------- passphrase ----------
function PassphraseForm({ userId, member, onDone, onCancel }: { userId: string; member: Member; onDone: (text: string) => void; onCancel: () => void }) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    const problem = passphraseProblem(next) ?? (next !== confirm ? "The two new passphrases don't match." : null);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const wrap = await changePassphrase(asRecord(member), userId, current, next);
      const r = await saveVaultPassphrase({ previous: member.wrappedPrivateKey, ...wrap, viaRecovery: false }); if (!r.ok) throw new Error(r.error);
      onDone("Passphrase changed. Your recovery key still works.");
    } catch (err) { setError(err instanceof VaultLockedError ? "Your current passphrase isn't right." : message(err, "Couldn't change the passphrase.")); } finally { setBusy(false); }
  }
  return <Card title="Change vault passphrase">
    <form onSubmit={save} className="max-w-xl space-y-4 text-sm">
      <p className="text-slate-500">Last changed {prettyDate(member.passphraseChangedAt)}.</p>
      <Field label="Current passphrase" hint="The one you unlock the vault with now."><input className="input" type="password" autoComplete="off" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New passphrase" hint="At least 14 characters."><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <Field label="Type it again" hint="The same passphrase."><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex gap-2"><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Change passphrase"}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  </Card>;
}

// ---------- activity ----------
function Activity({ events, names, folders }: { events: VaultState["events"]; names: Record<string, string>; folders: Record<string, string> }) {
  return <Card title="Recent vault activity" padded={false}>
    {events.length === 0 ? <p className="p-5 text-sm text-slate-500">Nothing yet.</p> : <ul className="divide-y divide-slate-100 text-sm">
      {events.map((e) => <li key={e.id} className="flex flex-wrap gap-x-3 gap-y-1 px-5 py-2.5">
        <span className="w-36 shrink-0 text-slate-500">{prettyDate(e.at)}</span>
        <span className={e.action === "unlock_failed" ? "font-medium text-red-700" : "text-slate-800"}>{EVENT_LABEL[e.action as VaultEvent] ?? e.action}{e.entryId && names[e.entryId] ? `: ${names[e.entryId]}` : e.entryId ? ": a deleted login" : e.folderId && folders[e.folderId] ? `: ${folders[e.folderId]}` : ""}</span>
        <span className="ml-auto text-xs text-slate-400">{e.who ?? "Removed user"}{e.ip ? ` · ${e.ip}` : ""}</span>
      </li>)}
    </ul>}
  </Card>;
}
