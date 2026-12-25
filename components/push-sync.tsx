"use client";
import { useEffect } from "react";
import { registerDevice } from "@/app/(app)/settings/notifications/actions";
import { currentSubscription, pushSupported } from "./push-client";

/** Keeps a device that already has push on linked to whoever is signed in. Does nothing where push is off. */
export function PushSync({ who }: { who: string }) {
  useEffect(() => {
    if (!pushSupported() || Notification.permission !== "granted") return;
    void (async () => {
      const sub = await currentSubscription();
      if (!sub) return;
      const mark = `${who}|${sub.endpoint}`;
      if (sessionStorage.getItem("mh_push") === mark) return;
      if ((await registerDevice(sub.toJSON())).ok) sessionStorage.setItem("mh_push", mark);
    })().catch(() => {});
  }, [who]);
  return null;
}
