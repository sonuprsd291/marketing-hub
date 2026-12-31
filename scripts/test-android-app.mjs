import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ANDROID_APP, assetLinks, offerPush } from '../lib/android-app.ts';
import { BRAND, MARK } from '../lib/brand.ts';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const RES = 'android/app/src/main/res';

test('the website vouches for the same app the Android project builds', () => {
  const gradle = read('android/app/build.gradle'), [link] = assetLinks();
  assert.ok(gradle.includes(`applicationId "${ANDROID_APP.packageName}"`));
  assert.ok(gradle.includes(`def hubHost = "${ANDROID_APP.host}"`));
  assert.deepEqual(link.relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(link.target.package_name, ANDROID_APP.packageName);
  assert.ok(link.target.sha256_cert_fingerprints.length > 0);
  for (const f of link.target.sha256_cert_fingerprints) assert.match(f, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
test('Android can read the verification file without signing in', () => {
  assert.ok(existsSync(new URL('../app/.well-known/assetlinks.json/route.ts', import.meta.url)));
  const matcher = /matcher: \["(.+)"\]/.exec(read('proxy.ts'))[1].replace(/\\\\/g, '\\');
  for (const path of ['/.well-known/assetlinks.json', '/icon-badge.png']) assert.ok(!new RegExp(`^${matcher}$`).test(path), path);
});
test('long-press shortcuts open the same pages in the app and the installed site', () => {
  const xml = read(`${RES}/xml/shortcuts.xml`), manifest = read('app/manifest.ts');
  const urls = [...xml.matchAll(/android:data="https:\/\/([^/"]+)([^"]*)"/g)];
  assert.equal(urls.length, 3);
  for (const [, host, path] of urls) { assert.equal(host, ANDROID_APP.host); assert.ok(manifest.includes(`url: "${path}"`), path); }
  assert.equal(xml.split(`targetPackage="${ANDROID_APP.packageName}"`).length - 1, 3);
});
test('the app uses the brand colour and drawing', () => {
  assert.ok(read(`${RES}/values/colors.xml`).includes(`<color name="brand">${BRAND.blue}</color>`));
  for (const f of ['ic_launcher_foreground', 'ic_launcher_monochrome', 'ic_notification', 'ic_splash']) assert.ok(read(`${RES}/drawable/${f}.xml`).includes(MARK.m), f);
  assert.ok(read('public/sw.js').includes('badge: "/icon-badge.png"') && existsSync(new URL('../public/icon-badge.png', import.meta.url)));
});
test('the app can ask for and show notifications', () => {
  const xml = read('android/app/src/main/AndroidManifest.xml');
  for (const part of ['android.permission.POST_NOTIFICATIONS', 'trusted.NotificationPermissionRequestActivity', 'trusted.DelegationService', 'trusted.SMALL_ICON']) assert.ok(xml.includes(part), part);
});
test('every activity the browser helper starts by itself is declared, or the app crashes on launch', () => {
  const xml = read('android/app/src/main/AndroidManifest.xml');
  for (const name of ['LauncherActivity', 'ManageDataLauncherActivity', 'FocusActivity', 'NotificationPermissionRequestActivity']) assert.match(xml, new RegExp(`<activity\\s+android:name="com\\.google\\.androidbrowserhelper\\.trusted\\.${name}"`), name);
});
test('the signing key can not be committed by accident', () => {
  const ignored = read('.gitignore');
  for (const line of ['/android/keystore.properties', '*.jks', '*.keystore']) assert.ok(ignored.includes(line), line);
});
test('push is offered once, and only where it can work', () => {
  const ready = { installed: true, supported: true, permission: 'default', subscribed: false, asked: false };
  assert.ok(offerPush(ready));
  assert.ok(offerPush({ ...ready, permission: 'granted' })); // Android 12 and older allow it without asking
  for (const no of [{ installed: false }, { supported: false }, { permission: 'denied' }, { subscribed: true }, { asked: true }]) assert.ok(!offerPush({ ...ready, ...no }), JSON.stringify(no));
});
