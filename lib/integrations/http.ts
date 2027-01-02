export class ApiError extends Error {
  constructor(
    public service: string,
    public status: number,
    message: string,
    /** Meta's own error numbers, when the answer carries them. */
    public code?: number,
    public subcode?: number,
    /** Meta says trying again later can work. */
    public transient?: boolean,
  ) {
    super(`[${service}] ${status}: ${message}`);
  }
}

/** Never reached the other side, so nothing was made there. */
const NEVER_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
/** A request that was sent, and nobody knows whether it was carried out: no answer in time, the line broke, or the server failed halfway. */
export function noClearAnswer(e: unknown): boolean {
  if (e instanceof ApiError) return e.status >= 500;
  const x = e as { name?: string; message?: string; cause?: { code?: string } } | null;
  if (x?.name === "TimeoutError" || x?.name === "AbortError") return true;
  return x?.name === "TypeError" && /fetch failed|terminated|network/i.test(x.message ?? "") && !NEVER_SENT.has(x.cause?.code ?? "");
}

export async function jsonFetch<T>(
  service: string,
  url: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } })?.error?.message ??
      (typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300));
    const err = (data as { error?: { code?: unknown; error_subcode?: unknown; is_transient?: unknown } } | null)?.error;
    const num = (v: unknown) => (typeof v === "number" ? v : undefined);
    throw new ApiError(service, res.status, msg, num(err?.code), num(err?.error_subcode), err?.is_transient === true);
  }
  return data as T;
}
