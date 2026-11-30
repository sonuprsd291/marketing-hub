import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import { db, oauthClients, oauthCodes, oauthTokens, users } from "./db";
import { isRole } from "./permissions";

/*
 * Minimal OAuth 2.1 authorization server for the Claude connector (MCP).
 * - Only Claude's redirect URIs are accepted: https://claude.ai/api/mcp/auth_callback (and claude.com), plus loopback for Claude Code.
 * - Authorization code + PKCE S256 only; public clients (no client secret).
 * - Codes, access and refresh tokens are random 256-bit values stored as SHA-256 hashes; refresh tokens rotate on use.
 * - Tokens carry the Hub user; every MCP call re-checks that the user is still active.
 */

export const SCOPE = "hub:read";
export const WRITE_SCOPE = "hub:write";
export const hasWrite = (scope: string) => scope.split(/\s+/).includes(WRITE_SCOPE);
export const ACCESS_TTL_S = 60 * 60; // 1 hour
const REFRESH_TTL_S = 30 * 24 * 60 * 60; // 30 days
const CODE_TTL_S = 5 * 60;

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");

/** Public base URL of the Hub (e.g. https://app.marketingwithdbs.com), from APP_URL. */
export function baseUrl(req?: Request | Headers) {
  const env = process.env.APP_URL?.replace(/\/+$/, "");
  if (env) return env;
  if (!req) throw new Error("APP_URL is not set.");
  // Self-hosted without APP_URL: use what the reverse proxy forwarded (nginx sets Host and X-Forwarded-Proto).
  const h = req instanceof Headers ? req : req.headers;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? (req instanceof Request ? new URL(req.url).host : "")).split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") ?? (req instanceof Request ? new URL(req.url).protocol.replace(":", "") : "https")).split(",")[0].trim();
  if (!/^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) throw new Error("Cannot work out this Hub's address. Set APP_URL.");
  return `${proto === "http" ? "http" : "https"}://${host}`;
}
export const mcpUrl = (req?: Request | Headers) => `${baseUrl(req)}/api/mcp`;

const HOSTED = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
/** Claude's hosted callback, or a loopback callback on any port (Claude Code). Nothing else. */
export function allowedRedirect(uri: string) {
  if (HOSTED.includes(uri)) return true;
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1") && !u.username && !u.password && !u.hash;
  } catch { return false; }
}
/** Redirect matches a registered one; loopback ports are ignored (RFC 8252 §7.3). */
export function redirectMatches(registered: string[], uri: string) {
  if (!allowedRedirect(uri)) return false;
  if (registered.includes(uri)) return true;
  const u = new URL(uri);
  if (u.protocol !== "http:") return false;
  return registered.some((r) => { try { const x = new URL(r); return x.protocol === "http:" && x.hostname === u.hostname && x.pathname === u.pathname; } catch { return false; } });
}

/** Client ID Metadata Documents are accepted only from Claude's own domains. */
const CIMD_HOSTS = new Set(["claude.ai", "claude.com", "www.claude.com"]);
export const isCimdId = (id: string) => { try { const u = new URL(id); return u.protocol === "https:" && CIMD_HOSTS.has(u.hostname); } catch { return false; } };

export async function getClient(clientId: string): Promise<{ id: string; name: string; redirectUris: string[] } | null> {
  if (isCimdId(clientId)) {
    try {
      const res = await fetch(clientId, { signal: AbortSignal.timeout(5000), redirect: "error" });
      if (!res.ok) return null;
      const doc = await res.json() as { client_id?: string; client_name?: string; redirect_uris?: unknown };
      if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) return null;
      const uris = doc.redirect_uris.filter((u): u is string => typeof u === "string" && allowedRedirect(u));
      return uris.length ? { id: clientId, name: String(doc.client_name ?? "Claude").slice(0, 80), redirectUris: uris } : null;
    } catch { return null; }
  }
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(clientId)) return null;
  const c = await db.query.oauthClients.findFirst({ where: eq(oauthClients.id, clientId) });
  return c ? { id: c.id, name: c.name, redirectUris: c.redirectUris } : null;
}

/** RFC 7591 dynamic registration: only Claude's redirect URIs are allowed. */
export async function registerClient(body: { redirect_uris?: unknown; client_name?: unknown }) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 5 || !uris.every(allowedRedirect)) throw new Error("redirect_uris must be Claude's callback (https://claude.ai/api/mcp/auth_callback) or a loopback address.");
  const id = randomBytes(18).toString("base64url");
  const name = typeof body.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : "Claude";
  await db.insert(oauthClients).values({ id, name, redirectUris: uris });
  return { client_id: id, client_name: name, redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", client_id_issued_at: Math.floor(Date.now() / 1000) };
}

export async function createCode(v: { clientId: string; userId: string; redirectUri: string; codeChallenge: string; scope: string; resource: string | null }) {
  const code = randomToken();
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date()));
  await db.insert(oauthCodes).values({ codeHash: sha256(code), ...v, expiresAt: new Date(Date.now() + CODE_TTL_S * 1000) });
  return code;
}

export class OAuthError extends Error { constructor(public code: string, message: string, public status = 400) { super(message); } }

const pkceOk = (verifier: string, challenge: string) => {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url")), b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
};

async function issue(clientId: string, clientName: string, userId: string, scope: string) {
  const access = randomToken(), refresh = randomToken();
  await db.insert(oauthTokens).values({ clientId, clientName, userId, scope, accessHash: sha256(access), refreshHash: sha256(refresh), accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000), refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_S * 1000) });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope };
}

/** Token endpoint: authorization_code (with PKCE) and refresh_token (rotating). */
export async function exchange(p: URLSearchParams) {
  const grant = p.get("grant_type"), clientId = p.get("client_id") ?? "";
  if (grant === "authorization_code") {
    const code = p.get("code") ?? "", verifier = p.get("code_verifier") ?? "", redirectUri = p.get("redirect_uri") ?? "";
    // Single use: delete first, then check what was deleted.
    const [row] = await db.delete(oauthCodes).where(eq(oauthCodes.codeHash, sha256(code))).returning();
    if (!row || row.expiresAt < new Date()) throw new OAuthError("invalid_grant", "Code is invalid or expired.");
    if (row.clientId !== clientId) throw new OAuthError("invalid_grant", "Code was issued to another client.");
    if (row.redirectUri !== redirectUri) throw new OAuthError("invalid_grant", "redirect_uri does not match.");
    if (!pkceOk(verifier, row.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE verification failed.");
    const client = await getClient(clientId);
    return issue(clientId, client?.name ?? "Claude", row.userId, row.scope);
  }
  if (grant === "refresh_token") {
    const hash = sha256(p.get("refresh_token") ?? "");
    const [row] = await db.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.refreshHash, hash), isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, new Date()))).returning();
    if (!row) throw new OAuthError("invalid_grant", "Refresh token is invalid, expired or already used.");
    if (clientId && row.clientId !== clientId) throw new OAuthError("invalid_grant", "Refresh token was issued to another client.");
    const user = await db.query.users.findFirst({ where: eq(users.id, row.userId) });
    if (!user?.active) throw new OAuthError("invalid_grant", "The Hub account is disabled.");
    return issue(row.clientId, row.clientName, row.userId, row.scope);
  }
  throw new OAuthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported.");
}

/** Bearer token → active Hub user, or null. */
export async function authenticate(req: Request) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const t = await db.query.oauthTokens.findFirst({ where: and(eq(oauthTokens.accessHash, sha256(m[1])), isNull(oauthTokens.revokedAt), gt(oauthTokens.accessExpiresAt, new Date())) });
  if (!t) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, t.userId) });
  if (!user?.active || !isRole(user.role)) return null;
  if (!t.lastUsedAt || Date.now() - t.lastUsedAt.getTime() > 5 * 60000) await db.update(oauthTokens).set({ lastUsedAt: new Date() }).where(eq(oauthTokens.id, t.id));
  return { userId: user.id, email: user.email, role: user.role, tokenId: t.id, clientName: t.clientName, scope: t.scope, name: user.name ?? user.email };
}

/** Active Claude connections (one row per refresh chain head). */
export const activeConnections = () =>
  db.select({ id: oauthTokens.id, clientName: oauthTokens.clientName, scope: oauthTokens.scope, userId: oauthTokens.userId, email: users.email, createdAt: oauthTokens.createdAt, lastUsedAt: oauthTokens.lastUsedAt, refreshExpiresAt: oauthTokens.refreshExpiresAt })
    .from(oauthTokens).innerJoin(users, eq(users.id, oauthTokens.userId)).where(and(isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, new Date())));

export async function revokeToken(id: string) { await db.update(oauthTokens).set({ revokedAt: new Date() }).where(eq(oauthTokens.id, id)); }
export async function revokeAllForUser(userId: string) { await db.update(oauthTokens).set({ revokedAt: new Date() }).where(and(eq(oauthTokens.userId, userId), isNull(oauthTokens.revokedAt))); }
/** Housekeeping: drop rows that can no longer be used. */
export const pruneTokens = () => db.delete(oauthTokens).where(or(lt(oauthTokens.refreshExpiresAt, new Date()), lt(oauthTokens.revokedAt, new Date(Date.now() - 7 * 86400000))));

/** Agency switch for changes through Claude: off (read only), drafts, or drafts + approvals. */
export type ClaudeWriteMode = "off" | "drafts" | "approve";
export async function getWriteMode(): Promise<ClaudeWriteMode> {
  const { getSetting } = await import("./settings");
  const v = await getSetting("claude_write_mode");
  return v === "drafts" || v === "approve" ? v : "off";
}
