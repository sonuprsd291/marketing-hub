/**
 * The Android app (android/): which app may open this Hub full screen and show its notifications as its own.
 * The fingerprint is public by design. The matching signing key is kept outside the repo (android/README.md).
 */
export const ANDROID_APP = {
  packageName: "com.marketingwithdbs.hub",
  host: "app.marketingwithdbs.com",
  /** Add Google Play's own signing fingerprint here too if the app is ever published there. */
  fingerprints: ["C2:20:50:A2:03:66:4C:57:8B:42:6E:14:57:8F:86:89:21:5B:E7:8C:3D:AE:59:A0:5D:E6:60:07:DA:6A:34:FF"],
} as const;

export const assetLinks = () => [{
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name: ANDROID_APP.packageName, sha256_cert_fingerprints: [...ANDROID_APP.fingerprints] },
}];

/** Offer push once: only in the installed app, where it is possible, not blocked, and this device is not already on. */
export const offerPush = (s: { installed: boolean; supported: boolean; permission: string; subscribed: boolean; asked: boolean }) =>
  s.installed && s.supported && s.permission !== "denied" && !s.subscribed && !s.asked;
