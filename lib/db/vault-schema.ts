/**
 * Client login vault tables. Kept out of schema.ts (and out of the `db.query` schema) on purpose: only the vault
 * page and its actions import this file, and scripts/test-vault-isolation.mjs fails the build if any Claude/MCP
 * tool, job or AI feature can reach it. Every secret column holds data encrypted in the browser; the server
 * has no key that opens it.
 */
import { sql } from "drizzle-orm";
import { pgTable, uuid, text, integer, timestamp, jsonb, serial, uniqueIndex, index } from "drizzle-orm/pg-core";
import { users, clients } from "./schema";
import type { Kdf } from "../vault/vault-crypto";

/** One row per person who has set up the vault: their public key and their private key, encrypted with their passphrase (and again with their recovery key). */
export const vaultMembers = pgTable("vault_members", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  publicKey: text("public_key").notNull(),
  wrappedPrivateKey: text("wrapped_private_key").notNull(),
  kdf: jsonb("kdf").$type<Kdf>().notNull(),
  recoveryWrappedPrivateKey: text("recovery_wrapped_private_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  passphraseChangedAt: timestamp("passphrase_changed_at", { withTimezone: true }).defaultNow().notNull(),
});

/** A folder of logins, normally one per client. The id is made in the browser, since it is part of what the keys are bound to. */
export const vaultFolders = pgTable("vault_folders", {
  id: uuid("id").primaryKey(),
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  keyVersion: integer("key_version").default(1).notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("vault_folders_client_idx").on(t.clientId).where(sql`${t.clientId} is not null`)]);

/** A folder's key, encrypted for one member (to their public key). Sharing adds rows; revoking will add a new key version. */
export const vaultFolderKeys = pgTable("vault_folder_keys", {
  folderId: uuid("folder_id").notNull().references(() => vaultFolders.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  keyVersion: integer("key_version").notNull(),
  wrappedKey: text("wrapped_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("vault_folder_keys_idx").on(t.folderId, t.userId, t.keyVersion)]);

/** One login or secure note. Only `type` is readable by the server; the name, address, username, password and notes are in `ciphertext`. */
export const vaultEntries = pgTable("vault_entries", {
  id: uuid("id").primaryKey(),
  folderId: uuid("folder_id").notNull().references(() => vaultFolders.id, { onDelete: "restrict" }),
  type: text("type").notNull(),
  keyVersion: integer("key_version").notNull(),
  wrappedKey: text("wrapped_key").notNull(),
  ciphertext: text("ciphertext").notNull(),
  revision: integer("revision").default(1).notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("vault_entries_folder_idx").on(t.folderId)]);

/** Who did what in the vault, when and from where. Never holds a secret or an entry's contents. Kept when the entry or person is deleted. */
export const vaultEvents = pgTable("vault_events", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  folderId: uuid("folder_id"),
  entryId: uuid("entry_id"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("vault_events_at_idx").on(t.at)]);

export type VaultMember = typeof vaultMembers.$inferSelect;
export type VaultFolder = typeof vaultFolders.$inferSelect;
export type VaultEntry = typeof vaultEntries.$inferSelect;
