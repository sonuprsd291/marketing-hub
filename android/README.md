# Marketing Hub for Android

A small Android app that opens the live Hub full screen in the phone's own Chrome engine (a Trusted Web Activity). Hub updates appear in the app as soon as they deploy, so the APK only needs rebuilding when something in this folder changes.

- **Notifications:** the Hub's existing web push, shown under the app's name and icon. No Firebase project. Each person turns them on when the app offers, or in Settings → Notifications.
- **Links:** `https://app.marketingwithdbs.com/...` links open in the app.
- **Shortcuts:** long-press the icon for Approvals, Alerts and Tasks.
- **Needs:** Android 8 or newer with Chrome (or another browser that supports Trusted Web Activities).

## How the site and the app trust each other

The Hub serves `/.well-known/assetlinks.json` from `lib/android-app.ts`, which lists the app's package name and signing fingerprint. If either is wrong, or the file isn't deployed yet, the app still opens but shows an address bar, and notifications come from Chrome. After fixing it, reinstall the app.

If the app goes on Google Play with Play App Signing, add the fingerprint from Play Console → App integrity to `fingerprints` as well.

## Install

The current app is in `releases/`. Download it on the phone and open it, or run `adb install -r android/releases/marketing-hub-1.0.1.apk` from the repo root.

## Build

Needs JDK 17+ and the Android SDK (platform 36).

1. Put `marketing-hub-upload.jks` and `keystore.properties` in this folder. Both are gitignored: never commit them. **Without this key you can't update an app people already have; they would have to uninstall it first.**
2. Raise `versionCode` and `versionName` in `app/build.gradle`.
3. Run `./gradlew assembleRelease`. The app is `app/build/outputs/apk/release/app-release.apk`. Copy it to `releases/` as `marketing-hub-<version>.apk` and remove the old one. For Google Play, run `./gradlew bundleRelease`.

Icons come from `lib/brand.ts`: run `npx tsx scripts/build-brand.ts` from the repo root after changing the logo.
