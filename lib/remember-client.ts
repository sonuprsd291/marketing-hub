/** Browser side of /api/active-client: never blocks navigation if it fails. */
export function rememberClient(id: string | null) {
  return fetch("/api/active-client", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }), keepalive: true }).then(() => undefined, () => undefined);
}
