/**
 * Client login vault: entry types, field lists and the shape checks the server applies to what the browser
 * sends. Pure (no server imports) so scripts/test-vault-rules.mjs can import it. The server checks shape and
 * size only: everything in an entry is encrypted before it leaves the browser.
 */
import type { UserRole } from "../permissions";

export type FieldKind = "text" | "url" | "secret" | "notes" | "date";
export type FieldDef = { key: string; label: string; kind: FieldKind; placeholder?: string; /** What to type, shown under the box. */ hint: string };
export type Sensitivity = "high" | "medium";
export type EntryTypeDef = { id: string; label: string; sensitivity: Sensitivity; fields: FieldDef[]; hint?: string };

const title: FieldDef = { key: "title", label: "Name", kind: "text", placeholder: "e.g. Main website admin", hint: "What this login is for, so others can find it." };
const loginUrl: FieldDef = { key: "url", label: "Login page", kind: "url", placeholder: "https://example.com/wp-admin", hint: "The page where you sign in, starting with https://." };
const username: FieldDef = { key: "username", label: "Username or email", kind: "text", hint: "Exactly as you type it to sign in." };
const password: FieldDef = { key: "password", label: "Password", kind: "secret", hint: "Capital letters and spaces count." };
const totp: FieldDef = { key: "totp", label: "2FA secret (only for shared accounts)", kind: "secret", hint: "The long setup key the site shows beside its QR code, not a 6-digit code." };
const notes: FieldDef = { key: "notes", label: "Notes", kind: "notes", hint: "Anything else needed to sign in. Locked like the password." };
const viaInvite = "Prefer the client's invite or partner access over their own password; note which here.";

export const ENTRY_TYPES: EntryTypeDef[] = [
  { id: "website", label: "Website admin", sensitivity: "high", fields: [title, loginUrl, username, password, totp, notes] },
  { id: "hosting", label: "Hosting (Hostinger, cPanel)", sensitivity: "high", fields: [title, { ...loginUrl, label: "Panel address", placeholder: "https://hpanel.hostinger.com" }, { ...username, label: "Account email" }, password, totp, notes] },
  { id: "domain", label: "Domain registrar", sensitivity: "high", fields: [title, { ...loginUrl, label: "Registrar login page" }, { ...username, label: "Account" }, password, totp, { key: "renewal", label: "Renewal date", kind: "date", hint: "When the domain must be paid for again." }, notes] },
  { id: "email", label: "Email account", sensitivity: "high", fields: [title, { ...username, label: "Email address" }, password, { key: "recovery", label: "Recovery email or phone", kind: "text", hint: "Where the account sends its codes." }, totp, notes] },
  { id: "google", label: "Google account (Ads, Analytics, Search Console, Business Profile, Merchant Center)", sensitivity: "medium", hint: viaInvite, fields: [title, { ...username, label: "Account email" }, { ...password, label: "Password (or leave blank: via client invite)" }, { key: "ids", label: "Account IDs", kind: "text", hint: "Separate several with commas." }, notes] },
  { id: "meta", label: "Meta (Business Manager, Facebook Page, Instagram)", sensitivity: "medium", hint: viaInvite, fields: [title, { ...username, label: "Account" }, { ...password, label: "Password (or leave blank: via partner access)" }, { key: "ids", label: "Business and Page IDs", kind: "text", hint: "Separate several with commas." }, notes] },
  { id: "tool", label: "Other tool (Canva, IndiaMART, CRM)", sensitivity: "medium", fields: [title, loginUrl, username, password, notes] },
  { id: "note", label: "Secure note", sensitivity: "high", hint: "Licence keys, FTP details, recovery codes.", fields: [title, { key: "notes", label: "Note", kind: "notes", hint: "Several lines are fine. Locked like a password." }] },
];
export const ENTRY_TYPE_IDS = ENTRY_TYPES.map((t) => t.id);
export const entryType = (id: string) => ENTRY_TYPES.find((t) => t.id === id) ?? ENTRY_TYPES[ENTRY_TYPES.length - 1];
export const FIELD_MAX = { text: 500, url: 2000, secret: 1000, notes: 10000, date: 10 } as const;

/** Keeps only the fields the type has, trimmed and within size. Returns the problem, if any, in plain words. */
export function cleanFields(typeId: string, input: Record<string, unknown>): { fields: Record<string, string>; problem: string | null } {
  const t = entryType(typeId); const fields: Record<string, string> = {};
  for (const f of t.fields) {
    const raw = input[f.key]; if (typeof raw !== "string") continue;
    const v = f.kind === "secret" || f.kind === "notes" ? raw : raw.trim();
    if (!v) continue;
    if (v.length > FIELD_MAX[f.kind]) return { fields, problem: `${f.label} is too long.` };
    if (f.kind === "url" && !/^https?:\/\/[^\s]+$/i.test(v)) return { fields, problem: `${f.label} must start with https:// (or http://).` };
    fields[f.key] = v;
  }
  if (!fields.title) return { fields, problem: "Give the login a name." };
  return { fields, problem: null };
}

/** Only owners use the vault for now; sharing with the team comes with access levels in a later step. */
export const canUseVault = (role: UserRole | string) => role === "owner";

// ---------- what the server accepts (encrypted blobs only) ----------
const B64 = "[A-Za-z0-9_-]+";
export const BLOB = new RegExp(`^v1\\.${B64}\\.${B64}$`);
export const FOLDER_KEY_BLOB = new RegExp(`^v1\\.${B64}\\.${B64}\\.${B64}$`);
export const PUBLIC_KEY = new RegExp(`^${B64}$`);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const BLOB_MAX = { identity: 1000, folderKey: 400, entryKey: 200, entry: 40000 } as const;

export const VAULT_EVENTS = ["setup", "unlock", "unlock_failed", "recovery_used", "passphrase_changed", "folder_created", "entry_created", "entry_updated", "entry_deleted", "reveal", "copy"] as const;
export type VaultEvent = typeof VAULT_EVENTS[number];
/** Events the browser reports (the server records the others itself when it stores the change). */
export const CLIENT_EVENTS: VaultEvent[] = ["unlock", "unlock_failed", "reveal", "copy"];
export const EVENT_LABEL: Record<VaultEvent, string> = {
  setup: "Set up the vault", unlock: "Unlocked", unlock_failed: "Wrong passphrase", recovery_used: "Reset passphrase with the recovery key",
  passphrase_changed: "Changed passphrase", folder_created: "Added a folder", entry_created: "Added a login", entry_updated: "Edited a login",
  entry_deleted: "Deleted a login", reveal: "Showed a password", copy: "Copied a secret",
};

/** Auto-lock and auto-hide timings (plan: 15 min idle lock, 20 s reveal, 30 s clipboard). */
export const LOCK_AFTER_MS = 15 * 60_000;
export const HIDE_AFTER_MS = 20_000;
export const CLEAR_CLIPBOARD_AFTER_MS = 30_000;

/** Folder label: the client's current name when the folder belongs to one. */
export const folderLabel = (f: { name: string; clientName?: string | null }) => f.clientName ?? f.name;

/** Search across decrypted entries: name, login page, username and the folder's client. */
export function matches(q: string, e: { fields: Record<string, string>; folder: string }) {
  const needle = q.trim().toLowerCase(); if (!needle) return true;
  return [e.fields.title, e.fields.url, e.fields.username, e.folder].some((v) => v?.toLowerCase().includes(needle));
}
