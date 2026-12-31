"use client";
import { useEffect, useState, useTransition } from "react";
import { BellRing } from "lucide-react";
import { useRouter } from "next/navigation";
import { offerPush } from "@/lib/android-app";
import { pushPublicKey } from "@/app/(app)/settings/notifications/actions";
import { currentSubscription, pushSupported, turnOnPush } from "./push-client";

const ASKED = "mh_push_asked";

/** In the installed app, offers notifications once after the first sign-in. Settings → Notifications has the full controls. */
export function PushPrompt() {
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null), [error, setError] = useState(""), [busy, start] = useTransition();
  useEffect(() => {
    void (async () => {
      const supported = pushSupported();
      const state = { installed: matchMedia("(display-mode: standalone)").matches, supported, permission: supported ? Notification.permission : "denied", subscribed: false, asked: localStorage.getItem(ASKED) !== null };
      if (!offerPush(state) || !offerPush({ ...state, subscribed: Boolean(await currentSubscription()) })) return;
      setKey(await pushPublicKey());
    })().catch(() => {});
  }, []);
  if (!key) return null;
  const close = () => { localStorage.setItem(ASKED, "1"); setKey(null); };
  const on = () => start(async () => {
    setError("");
    try { await turnOnPush(key); close(); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Try again."); }
  });
  return <section aria-label="Turn on notifications" className="push-prompt no-print">
    <BellRing size={20} aria-hidden="true" />
    <div className="min-w-0 flex-1">
      <b>Get notified on this device</b>
      <p>New leads, alerts and approvals, even when the app is closed.</p>
      {error && <p role="alert" className="push-prompt-error">{error}</p>}
      <div className="mt-3 flex gap-2"><button type="button" className="btn-primary" disabled={busy} onClick={on}>{busy ? "Turning on…" : "Turn on"}</button><button type="button" className="btn" disabled={busy} onClick={close}>Not now</button></div>
    </div>
  </section>;
}
