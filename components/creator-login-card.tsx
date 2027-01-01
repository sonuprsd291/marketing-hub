import { ConnPanel, type ConnState } from "./conn-panel";
import { SubmitButton } from "./client-widgets";
import { prettyDate } from "@/lib/dates";
import { CREATOR_LOGIN_PERMISSIONS } from "@/lib/creator-login-rules";
import type { creatorLogin } from "@/lib/creator-login";
import { disconnect, saveCreatorLoginToken } from "@/app/(app)/actions";

/** The same status in the overview and on the connection's own page. */
export function creatorLoginStatus(login: Awaited<ReturnType<typeof creatorLogin>> | null): { state: ConnState; label: string } {
  if (!login || login.state === "none") return { state: "idle", label: "Not set up" };
  if (login.state !== "ok") return { state: "warn", label: login.state === "ended" ? "Ended" : "Ends soon" };
  return login.scopes && CREATOR_LOGIN_PERMISSIONS.some((p) => !login.scopes!.includes(p)) ? { state: "warn", label: "Permissions missing" } : { state: "on", label: "Connected" };
}

/** Settings → Connections: the Facebook login used only for creator search and messages. */
export function CreatorLoginCard({ login }: { login: Awaited<ReturnType<typeof creatorLogin>> }) {
  const on = login.state !== "none", back = "/settings?tab=connections#settings-creators", missing = login.scopes ? CREATOR_LOGIN_PERMISSIONS.filter((p) => !login.scopes!.includes(p)) : [];
  const until = login.expires ? prettyDate(login.expires.toISOString().slice(0, 10)) : null;
  return <ConnPanel id="settings-creators" service="creators" title="Creator login" {...creatorLoginStatus(login)}>
    <div className="space-y-4 text-sm">
      <p className="text-gray-600">Used only for creator search, messages and replies. Meta doesn’t offer these on the System User token, so they need a person’s Facebook login. Ads and posts keep using the Meta connection.</p>
      {on && <div className="conn-status"><span className={`conn-dot ${login.state === "ok" && !missing.length ? "is-on" : "is-warn"}`} /><div className="min-w-0"><p className="font-medium text-slate-900">Connected as {login.name ?? "Facebook user"}</p><p className="text-xs text-slate-500">{login.state === "ended" ? `Ended ${until}. Add a new login below.` : until ? `Works until ${until}` : "No end date"}{missing.length > 0 && <> · missing <code className="break-words">{missing.join(", ")}</code></>}</p></div></div>}
      <details className="conn-more" open={login.state !== "ok" || undefined}><summary>{on ? "Replace login" : "Add login"}</summary>
        <form action={saveCreatorLoginToken} className="mt-3 space-y-2"><input type="hidden" name="returnTo" value={back} />
          <input name="token" type="password" placeholder="Paste the extended user token" aria-label="Creator login token" className="input" autoComplete="off" /><small className="field-note">One long line of letters and numbers. The steps are under “How to get it”.</small>
          <SubmitButton className="btn-primary" pendingText="Checking…">Check &amp; save</SubmitButton></form>
        <details className="setup-details mt-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><summary>How to get it</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-4">
            <li>Open <a className="link" href="https://developers.facebook.com/tools/explorer" target="_blank" rel="noreferrer">Graph API Explorer</a>, choose your app, then Get User Access Token.</li>
            <li>Add: <code className="break-words">{CREATOR_LOGIN_PERMISSIONS.join(", ")}</code>.</li>
            <li>Generate it and select every client Page and Instagram account that works with creators.</li>
            <li>Paste it in the <a className="link" href="https://developers.facebook.com/tools/debug/accesstoken/" target="_blank" rel="noreferrer">Access Token Debugger</a>, click Debug, then Extend Access Token at the bottom.</li>
            <li>Copy the new token and paste it above. It usually lasts about 60 days.</li></ol></details>
      </details>
      {on && <form action={disconnect}><input type="hidden" name="returnTo" value={back} /><input type="hidden" name="provider" value="meta_creators" /><SubmitButton className="btn btn-sm" confirm="Remove the creator login? Creator search and sending from the Hub stop working.">Remove</SubmitButton></form>}
    </div>
  </ConnPanel>;
}
