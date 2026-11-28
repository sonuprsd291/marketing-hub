import { jsonFetch } from "./http";

export const normalizeRepo = (input: string) => {
  const s = input.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s)) throw new Error("Enter the repository as owner/name, e.g. acme/website.");
  return s;
};
export const validBranch = (b: string) => /^[A-Za-z0-9._\/-]{1,200}$/.test(b) && !b.includes("..") && !b.startsWith("/") && !b.endsWith("/");

/** GitHub REST API with a fine-grained token limited to one repository (Contents + Pull requests: read & write). */
export function githubClient(repo: string, token: string) {
  const base = `https://api.github.com/repos/${normalizeRepo(repo)}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "DBS-Marketing-Hub" };
  const call = <T>(path: string, init: RequestInit & { json?: unknown } = {}) =>
    jsonFetch<T>("github", `${base}${path}`, { ...init, signal: AbortSignal.timeout(30000), headers: { ...headers, ...init.headers } });
  const ref = (b: string) => encodeURIComponent(b).replace(/%2F/g, "/");
  return {
    repoInfo: () => call<{ full_name: string; default_branch: string; private: boolean; permissions?: { push?: boolean } }>(""),
    branchSha: async (branch: string) => (await call<{ object: { sha: string } }>(`/git/ref/heads/${ref(branch)}`)).object.sha,
    async branchExists(branch: string) { try { await call(`/git/ref/heads/${ref(branch)}`); return true; } catch { return false; } },
    createBranch: (branch: string, sha: string) => call("/git/refs", { method: "POST", json: { ref: `refs/heads/${branch}`, sha } }),
    /** Whole repository at a branch, as a gzipped tarball. */
    async tarball(branch: string) {
      const res = await fetch(`${base}/tarball/${ref(branch)}`, { headers, redirect: "follow", signal: AbortSignal.timeout(90000) });
      if (!res.ok) throw new Error(`[github] ${res.status}: could not download the repository.`);
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > 150_000_000) throw new Error("The repository is too large to scan (over 150 MB).");
      return Buffer.from(await res.arrayBuffer());
    },
    async getFile(path: string, branch: string) {
      const f = await call<{ sha: string; content: string; encoding: string }>(`/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`);
      return { sha: f.sha, text: Buffer.from(f.content, "base64").toString("utf8") };
    },
    putFile: (path: string, branch: string, text: string, sha: string, message: string) =>
      call<{ commit: { sha: string } }>(`/contents/${path.split("/").map(encodeURIComponent).join("/")}`, { method: "PUT", json: { message, content: Buffer.from(text, "utf8").toString("base64"), sha, branch } }),
    openPr: (p: { title: string; body: string; head: string; base: string }) => call<{ number: number; html_url: string }>("/pulls", { method: "POST", json: p }),
    getPr: (n: number) => call<{ number: number; state: "open" | "closed"; merged: boolean; merged_at: string | null; html_url: string }>(`/pulls/${n}`),
    updatePr: (n: number, body: string) => call(`/pulls/${n}`, { method: "PATCH", json: { body } }),
    findOpenPr: async (head: string) => (await call<{ number: number; html_url: string }[]>(`/pulls?state=open&head=${encodeURIComponent(`${normalizeRepo(repo).split("/")[0]}:${head}`)}`))[0] ?? null,
  };
}
