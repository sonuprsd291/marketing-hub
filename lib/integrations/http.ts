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
