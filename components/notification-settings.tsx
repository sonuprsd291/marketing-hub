"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellOff, BellRing, Smartphone } from "lucide-react";
import { Badge, Card } from "./ui";
import { currentSubscription, isIos, pushSupported, turnOffPush, turnOnPush } from "./push-client";
import { removePushDevice, sendTestPush, setEmailFeature, setPushFeature } from "@/app/(app)/settings/notifications/actions";

type Item = { id: string; label: string; text: string; on: boolean };
type State = "checking" | "on" | "off" | "blocked" | "ios" | "unsupported";

function Switches({ items, save, name }: { items: Item[]; save: (id: string, on: boolean) => Promise<{ ok: boolean; error?: string }>; name: string }) {
  const [on, setOn] = useState(() => Object.fromEntries(items.map((i) => [i.id, i.on])));
  const [error, setError] = useState("");
  async function flip(id: string, next: boolean) {
    setError(""); setOn((v) => ({ ...v, [id]: next }));
    const r = await save(id, next).catch(() => ({ ok: false, error: undefined }));
    if (!r.ok) { setOn((v) => ({ ...v, [id]: !next })); setError(r.error ?? "Not saved. Check your connection and try again."); }
  }
  return <><ul className="notify-list">{items.map((i) => <li key={i.id}><label className="notify-row"><span className="min-w-0 flex-1"><b>{i.label}</b><span>{i.text}</span></span><input type="checkbox" role="switch" className="switch" name={`${name}-${i.id}`} checked={on[i.id]} onChange={(e) => void flip(i.id, e.target.checked)} /></label></li>)}</ul>{error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}</>;
}

export function NotificationSettings({ publicKey, features, emails, emailNote, devices, currentId }: { publicKey: string | null; features: Item[]; emails: Item[] | null; emailNote: string | null; devices: { id: string; label: string; added: string }[]; currentId: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<State>("checking"), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null), [busy, start] = useTransition();
  const here = devices.some((d) => d.id === currentId);
  useEffect(() => {
    void (async (): Promise<State> => {
      if (!pushSupported()) return isIos() ? "ios" : "unsupported";
      if (Notification.permission === "denied") return "blocked";
      return Notification.permission === "granted" && here && (await currentSubscription()) ? "on" : "off";
    })().then(setState, () => setState("unsupported"));
  }, [here]);
  const run = (work: () => Promise<string>) => start(async () => { setNote(null); try { setNote({ ok: true, text: await work() }); } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : "Something went wrong. Try again." }); if (pushSupported() && Notification.permission === "denied") setState("blocked"); } router.refresh(); });
  const on = () => run(async () => { await turnOnPush(publicKey!); setState("on"); return "Push notifications are on for this device."; });
  const off = () => run(async () => { await turnOffPush(); await removePushDevice(null); setState("off"); return "Push notifications are off for this device."; });
  const test = () => run(async () => { const r = await sendTestPush(); if (!r.ok) throw new Error(r.error); return "Test sent. It should appear in a few seconds."; });
  const HELP: Record<State, string> = {
    checking: "Checking this device…",
    on: "You get the notifications you choose below, even when the Hub is closed.",
    off: "Get a notification on this phone or computer, even when the Hub is closed.",
    blocked: "Notifications are blocked. Allow them in your browser's site settings, or in your phone's settings if you use the app, then reload this page.",
    ios: "On iPhone and iPad, add the Hub to your Home Screen first: open it in Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.",
    unsupported: "This browser can't show push notifications. Try Chrome, Edge, Firefox or Safari.",
  };
  return <div className="settings-form-panel space-y-6">
    <Card id="settings-push" title="Push on this device" actions={state === "on" ? <Badge tone="green">On</Badge> : state === "checking" ? undefined : <Badge tone={state === "blocked" ? "amber" : "gray"}>{state === "blocked" ? "Blocked" : "Off"}</Badge>}>
      <p className="text-sm text-gray-600">{publicKey ? HELP[state] : "Push keys could not be read. Check that AUTH_SECRET and CREDENTIALS_KEY on the server have not changed."}</p>
      {publicKey && (state === "off" || state === "on") && <div className="mt-4 flex flex-wrap gap-2">
        {state === "off" ? <button type="button" className="btn-primary" disabled={busy} onClick={on}><BellRing size={16} /> {busy ? "Turning on…" : "Turn on push"}</button>
          : <><button type="button" className="btn-primary" disabled={busy} onClick={test}><BellRing size={16} /> Send a test</button><button type="button" className="btn" disabled={busy} onClick={off}><BellOff size={16} /> Turn off</button></>}
      </div>}
      {note && <p role="status" className={`mt-3 text-sm ${note.ok ? "text-green-700" : "text-red-700"}`}>{note.text}</p>}
      {devices.length > 0 && <div className="mt-5"><p className="label">Your devices</p><ul className="notify-list">{devices.map((d) => <li key={d.id} className="notify-row"><Smartphone size={16} aria-hidden="true" /><span className="min-w-0 flex-1"><b>{d.label}{d.id === currentId && " (this device)"}</b><span>Added {d.added}</span></span>{d.id !== currentId && <button type="button" className="btn" disabled={busy} aria-label={`Remove ${d.label}`} onClick={() => run(async () => { await removePushDevice(d.id); return `${d.label} removed.`; })}>Remove</button>}</li>)}</ul></div>}
    </Card>
    <Card id="settings-push-features" title="What to notify you about"><p className="mb-2 text-sm text-gray-600">These are yours only and apply to all your devices. New items are checked every 15 minutes and grouped.</p><Switches items={features} save={setPushFeature} name="push" /></Card>
    {emails && <Card id="settings-email-features" title="Agency emails"><p className="mb-2 text-sm text-gray-600">{emailNote}</p><Switches items={emails} save={setEmailFeature} name="email" /></Card>}
  </div>;
}
