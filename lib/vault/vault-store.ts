import "server-only";
/**
 * Client login vault: server storage. Stores and returns encrypted data only; it has no key that opens it.
 * Isolated from Claude/MCP tools, jobs and AI features (scripts/test-vault-isolation.mjs).
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, clients, users } from "@/lib/db";
import { vaultMembers, vaultFolders, vaultFolderKeys, vaultEntries, vaultEvents } from "@/lib/db/vault-schema";
import { requireUser } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import type { Kdf } from "./vault-crypto";
import { canUseVault, type VaultEvent } from "./vault-rules";

/** Signed in, and allowed to use the vault (owners only for now). */
export async function requireVaultAccess() {
  const user = await requireUser();
  if (!canUseVault(user.role)) redirect("/forbidden");
  return user;
}

export async function logVaultEvent(userId: string, action: VaultEvent, ids: { folderId?: string | null; entryId?: string | null } = {}) {
  const h = await headers();
  await db.insert(vaultEvents).values({ userId, action, folderId: ids.folderId ?? null, entryId: ids.entryId ?? null, ip: clientIp((n) => h.get(n)), userAgent: h.get("user-agent")?.slice(0, 300) ?? null });
}

/** Everything the vault page needs, all encrypted except folder names, client names and entry types. */
export async function vaultState(userId: string) {
  const [member] = await db.select().from(vaultMembers).where(eq(vaultMembers.userId, userId));
  const clientList = await db.select({ id: clients.id, name: clients.name }).from(clients).orderBy(asc(clients.name));
  if (!member) return { member: null, folders: [], entries: [], clients: clientList, events: [] };
  const folders = await db.select({ id: vaultFolders.id, name: vaultFolders.name, clientId: vaultFolders.clientId, clientName: clients.name, keyVersion: vaultFolders.keyVersion, wrappedKey: vaultFolderKeys.wrappedKey })
    .from(vaultFolders)
    .innerJoin(vaultFolderKeys, and(eq(vaultFolderKeys.folderId, vaultFolders.id), eq(vaultFolderKeys.userId, userId), eq(vaultFolderKeys.keyVersion, vaultFolders.keyVersion)))
    .leftJoin(clients, eq(clients.id, vaultFolders.clientId))
    .orderBy(asc(sql`coalesce(${clients.name}, ${vaultFolders.name})`));
  const ids = folders.map((f) => f.id);
  const entries = ids.length ? await db.select({ id: vaultEntries.id, folderId: vaultEntries.folderId, type: vaultEntries.type, keyVersion: vaultEntries.keyVersion, wrappedKey: vaultEntries.wrappedKey, ciphertext: vaultEntries.ciphertext, revision: vaultEntries.revision, updatedAt: vaultEntries.updatedAt })
    .from(vaultEntries).where(inArray(vaultEntries.folderId, ids)).orderBy(desc(vaultEntries.updatedAt)) : [];
  const events = await db.select({ id: vaultEvents.id, action: vaultEvents.action, entryId: vaultEvents.entryId, folderId: vaultEvents.folderId, ip: vaultEvents.ip, userAgent: vaultEvents.userAgent, at: vaultEvents.at, who: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(vaultEvents).leftJoin(users, eq(users.id, vaultEvents.userId)).orderBy(desc(vaultEvents.at)).limit(40);
  return {
    member: { publicKey: member.publicKey, wrappedPrivateKey: member.wrappedPrivateKey, kdf: member.kdf, recoveryWrappedPrivateKey: member.recoveryWrappedPrivateKey, passphraseChangedAt: member.passphraseChangedAt.toISOString() },
    folders, entries: entries.map((e) => ({ ...e, updatedAt: e.updatedAt.toISOString() })), clients: clientList, events: events.map((e) => ({ ...e, at: e.at.toISOString() })),
  };
}
export type VaultState = Awaited<ReturnType<typeof vaultState>>;

export async function createMember(userId: string, m: { publicKey: string; wrappedPrivateKey: string; kdf: Kdf; recoveryWrappedPrivateKey: string }) {
  // Never overwrites: a second setup would orphan every folder key wrapped for the first identity.
  const rows = await db.insert(vaultMembers).values({ userId, ...m }).onConflictDoNothing().returning({ userId: vaultMembers.userId });
  return rows.length > 0;
}

/** Replaces the passphrase wrap only if it is still the one the browser opened (no lost update). The public key never changes. */
export async function replacePassphraseWrap(userId: string, previous: string, next: { wrappedPrivateKey: string; kdf: Kdf }) {
  const rows = await db.update(vaultMembers).set({ ...next, passphraseChangedAt: new Date() })
    .where(and(eq(vaultMembers.userId, userId), eq(vaultMembers.wrappedPrivateKey, previous))).returning({ userId: vaultMembers.userId });
  return rows.length > 0;
}

export async function createFolder(userId: string, f: { id: string; clientId: string | null; name: string; wrappedKey: string }) {
  return db.transaction(async (tx) => {
    const [member] = await tx.select({ userId: vaultMembers.userId }).from(vaultMembers).where(eq(vaultMembers.userId, userId));
    if (!member) return "Set up the vault first.";
    if (f.clientId) {
      const [client] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, f.clientId));
      if (!client) return "That client no longer exists.";
      const [existing] = await tx.select({ id: vaultFolders.id }).from(vaultFolders).where(eq(vaultFolders.clientId, f.clientId));
      if (existing) return "That client already has a folder.";
    }
    const inserted = await tx.insert(vaultFolders).values({ id: f.id, clientId: f.clientId, name: f.name, keyVersion: 1, createdBy: userId }).onConflictDoNothing().returning({ id: vaultFolders.id });
    if (!inserted.length) return "That folder already exists.";
    await tx.insert(vaultFolderKeys).values({ folderId: f.id, userId, keyVersion: 1, wrappedKey: f.wrappedKey });
    return null;
  });
}

/** The folder's current key version, if this person holds a key for it. */
async function folderFor(userId: string, folderId: string) {
  const [row] = await db.select({ keyVersion: vaultFolders.keyVersion }).from(vaultFolders)
    .innerJoin(vaultFolderKeys, and(eq(vaultFolderKeys.folderId, vaultFolders.id), eq(vaultFolderKeys.userId, userId), eq(vaultFolderKeys.keyVersion, vaultFolders.keyVersion)))
    .where(eq(vaultFolders.id, folderId));
  return row ?? null;
}

type EntryInput = { id: string; folderId: string; type: string; keyVersion: number; wrappedKey: string; ciphertext: string };
export async function createEntry(userId: string, e: EntryInput) {
  const folder = await folderFor(userId, e.folderId);
  if (!folder) return "You don't have access to that folder.";
  if (folder.keyVersion !== e.keyVersion) return "The folder's key changed. Reload the page and try again.";
  const rows = await db.insert(vaultEntries).values({ ...e, createdBy: userId, updatedBy: userId }).onConflictDoNothing().returning({ id: vaultEntries.id });
  return rows.length ? null : "That login already exists.";
}

/** Saves an edit only if nobody saved a newer one since it was opened (revision check). Entries stay in their folder. */
export async function updateEntry(userId: string, e: EntryInput & { revision: number }) {
  const folder = await folderFor(userId, e.folderId);
  if (!folder) return "You don't have access to that folder.";
  if (folder.keyVersion !== e.keyVersion) return "The folder's key changed. Reload the page and try again.";
  const rows = await db.update(vaultEntries)
    .set({ type: e.type, keyVersion: e.keyVersion, wrappedKey: e.wrappedKey, ciphertext: e.ciphertext, revision: sql`${vaultEntries.revision} + 1`, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(vaultEntries.id, e.id), eq(vaultEntries.folderId, e.folderId), eq(vaultEntries.revision, e.revision))).returning({ id: vaultEntries.id });
  return rows.length ? null : "Someone else changed this login since you opened it. Reload the page to see their version.";
}

export async function deleteEntry(userId: string, id: string, folderId: string) {
  if (!await folderFor(userId, folderId)) return "You don't have access to that folder.";
  const rows = await db.delete(vaultEntries).where(and(eq(vaultEntries.id, id), eq(vaultEntries.folderId, folderId))).returning({ id: vaultEntries.id });
  return rows.length ? null : "That login was already deleted.";
}

export async function hasEntry(userId: string, id: string) {
  const [row] = await db.select({ folderId: vaultEntries.folderId }).from(vaultEntries).where(eq(vaultEntries.id, id));
  return row && await folderFor(userId, row.folderId) ? row.folderId : null;
}
