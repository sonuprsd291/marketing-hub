import { registerDevice } from "@/app/(app)/settings/notifications/actions";

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const currentSubscription = async () => (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription() ?? null;
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Asks for permission (must follow a tap), subscribes this browser and saves it. Throws with a message to show. */
export async function turnOnPush(publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked. Allow them in your browser's site settings, or in your phone's settings if you use the app, then try again.");
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe(); // an old one may use other keys
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) }).catch(() => { throw new Error("The browser could not turn on push notifications. Check your connection and try again."); });
  const r = await registerDevice(sub.toJSON());
  if (!r.ok) { await sub.unsubscribe(); throw new Error(r.error); }
}
export async function turnOffPush() { await (await currentSubscription())?.unsubscribe(); }
