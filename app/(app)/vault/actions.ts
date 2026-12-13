"use server";
/**
 * Client login vault actions. They receive and store encrypted data only: the browser encrypts every login
 * before calling them, and nothing here can decrypt it. Owners only for now (requireVaultAccess).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireVaultAccess, logVaultEvent, createMember, replacePassphraseWrap, createFolder, createEntry, updateEntry, deleteEntry, hasEntry } from "@/lib/vault/vault-store";
import { BLOB, FOLDER_KEY_BLOB, PUBLIC_KEY, UUID, BLOB_MAX, ENTRY_TYPE_IDS, CLIENT_EVENTS, type VaultEvent } from "@/lib/vault/vault-rules";

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const done = (): Result => { revalidatePath("/vault"); return { ok: true }; };

const uuid = z.string().regex(UUID);
const blob = (max: number) => z.string().max(max).regex(BLOB);
const kdf = z.object({ alg: z.literal("argon2id"), m: z.number().int().min(8192).max(1048576), t: z.number().int().min(1).max(20), p: z.number().int().min(1).max(8), salt: z.string().min(16).max(64).regex(PUBLIC_KEY) });
const entry = z.object({ id: uuid, folderId: uuid, type: z.enum(ENTRY_TYPE_IDS as [string, ...string[]]), keyVersion: z.number().int().min(1), wrappedKey: blob(BLOB_MAX.entryKey), ciphertext: blob(BLOB_MAX.entry) });

export async function setupVault(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = z.object({ publicKey: z.string().max(400).regex(PUBLIC_KEY), wrappedPrivateKey: blob(BLOB_MAX.identity), kdf, recoveryWrappedPrivateKey: blob(BLOB_MAX.identity) }).safeParse(input);
  if (!p.success) return fail("The vault setup data wasn't valid. Reload the page and try again.");
  if (!await createMember(user.userId, p.data)) return fail("Your vault is already set up. Reload the page to unlock it.");
  await logVaultEvent(user.userId, "setup");
  return done();
}

export async function saveVaultPassphrase(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = z.object({ previous: blob(BLOB_MAX.identity), wrappedPrivateKey: blob(BLOB_MAX.identity), kdf, viaRecovery: z.boolean() }).safeParse(input);
  if (!p.success) return fail("The new passphrase data wasn't valid. Nothing was changed.");
  if (!await replacePassphraseWrap(user.userId, p.data.previous, { wrappedPrivateKey: p.data.wrappedPrivateKey, kdf: p.data.kdf })) return fail("Your passphrase was changed somewhere else. Reload the page and try again.");
  await logVaultEvent(user.userId, p.data.viaRecovery ? "recovery_used" : "passphrase_changed");
  return done();
}

export async function addVaultFolder(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = z.object({ id: uuid, clientId: uuid.nullable(), name: z.string().trim().min(1).max(120), wrappedKey: z.string().max(BLOB_MAX.folderKey).regex(FOLDER_KEY_BLOB) }).safeParse(input);
  if (!p.success) return fail("Give the folder a name of up to 120 characters.");
  const error = await createFolder(user.userId, p.data);
  if (error) return fail(error);
  await logVaultEvent(user.userId, "folder_created", { folderId: p.data.id });
  return done();
}

export async function saveVaultEntry(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = entry.extend({ revision: z.number().int().min(1).nullable() }).safeParse(input);
  if (!p.success) return fail("The login couldn't be saved: its data wasn't valid. Reload the page and try again.");
  const { revision, ...e } = p.data;
  const error = revision === null ? await createEntry(user.userId, e) : await updateEntry(user.userId, { ...e, revision });
  if (error) return fail(error);
  await logVaultEvent(user.userId, revision === null ? "entry_created" : "entry_updated", { folderId: e.folderId, entryId: e.id });
  return done();
}

export async function removeVaultEntry(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = z.object({ id: uuid, folderId: uuid }).safeParse(input);
  if (!p.success) return fail("That login wasn't found.");
  const error = await deleteEntry(user.userId, p.data.id, p.data.folderId);
  if (error) return fail(error);
  await logVaultEvent(user.userId, "entry_deleted", p.data);
  return done();
}

/** Unlocks, failed unlocks, reveals and copies happen in the browser, which reports them here for the activity log. */
export async function recordVaultEvent(input: unknown): Promise<Result> {
  const user = await requireVaultAccess();
  const p = z.object({ action: z.enum(CLIENT_EVENTS as [VaultEvent, ...VaultEvent[]]), entryId: uuid.nullable() }).safeParse(input);
  if (!p.success) return fail("Unknown vault event.");
  const folderId = p.data.entryId ? await hasEntry(user.userId, p.data.entryId) : null;
  if (p.data.entryId && !folderId) return fail("That login wasn't found.");
  await logVaultEvent(user.userId, p.data.action, { folderId, entryId: p.data.entryId });
  return { ok: true };
}
