import "server-only";
import { eq } from "drizzle-orm";
import { db, repoConnections, type RepoConnection } from "../db";
import { seal, open } from "../secret-box";
import { githubClient, normalizeRepo, validBranch } from "../integrations/github";

const PURPOSE = "repo-connection";

export async function getRepo(clientId: string) {
  return (await db.query.repoConnections.findFirst({ where: eq(repoConnections.clientId, clientId) })) ?? null;
}
export const repoClient = (r: RepoConnection) => githubClient(r.repo, open(PURPOSE, r.secret));
export const publicRepo = (r: RepoConnection) => ({ repo: r.repo, branch: r.branch, batching: r.batching, status: r.status, lastError: r.lastError, updatedAt: r.updatedAt });

/** Tests the token against the repository and branch, then saves. A blank token keeps the stored one for the same repository. */
export async function saveRepo(input: { clientId: string; repo: string; branch: string; token: string | null; batching: "weekly" | "each" }) {
  const repo = normalizeRepo(input.repo);
  const branch = input.branch.trim() || "main";
  if (!validBranch(branch)) throw new Error("That branch name is not valid.");
  const existing = await getRepo(input.clientId);
  if (existing && !input.token && existing.repo !== repo) throw new Error("Enter the access token again when changing the repository.");
  const token = input.token?.trim() || (existing ? open(PURPOSE, existing.secret) : "");
  if (!token) throw new Error("Enter a GitHub access token.");
  const gh = githubClient(repo, token);
  const info = await gh.repoInfo().catch((e) => { throw new Error(`GitHub refused the token for ${repo}. ${e instanceof Error ? e.message : ""}`.trim()); });
  if (info.permissions && info.permissions.push === false) throw new Error("This token can read the repository but cannot write to it. Give it Contents and Pull requests: read and write.");
  await gh.branchSha(branch).catch(() => { throw new Error(`Branch "${branch}" was not found in ${repo}.`); });
  const values = { clientId: input.clientId, provider: "github", repo, branch, secret: seal(PURPOSE, token), batching: input.batching, status: "ok", lastError: null, data: { defaultBranch: info.default_branch, private: info.private }, updatedAt: new Date() };
  await db.insert(repoConnections).values(values).onConflictDoUpdate({ target: repoConnections.clientId, set: values });
}
export async function removeRepo(clientId: string) { await db.delete(repoConnections).where(eq(repoConnections.clientId, clientId)); }
