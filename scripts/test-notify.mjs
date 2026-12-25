import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compose, deviceLabel, featureAllowed, featureOn, isPushService, parseEmailSwitches, scanWindow, NOTIFY_FEATURES, NOTIFY_KINDS } from '../lib/notify-rules.ts';
import { hasPermission } from '../lib/permissions.ts';
import { settingsTab, settingsGroups } from '../lib/settings-navigation.ts';

test('each feature can be switched on or off, and starts on its default', () => {
  assert.equal(featureOn({}, 'alerts'), true);
  assert.equal(featureOn({ alerts: false }, 'alerts'), false);
  assert.equal(featureOn(null, 'ideas'), false);
  assert.equal(featureOn({ ideas: true }, 'ideas'), true);
  // A switch nobody uses, or a message nobody can switch off, is a bug.
  assert.deepEqual([...new Set(Object.values(NOTIFY_KINDS).map((k) => k.feature))].sort(), NOTIFY_FEATURES.map((f) => f.id).sort());
});
test('viewers are not asked to approve things, and only managers hear about failed jobs', () => {
  const sees = (role) => NOTIFY_FEATURES.filter((f) => featureAllowed(f.id, (p) => hasPermission(role, p))).map((f) => f.id);
  assert.deepEqual(sees('viewer'), ['alerts', 'leads', 'reviews', 'tasks', 'ideas']);
  assert.ok(sees('editor').includes('website') && !sees('editor').includes('jobs'));
  assert.equal(sees('owner').length, NOTIFY_FEATURES.length);
});
test('items are grouped into one message per kind', () => {
  assert.equal(compose('lead', []), null);
  assert.deepEqual(compose('lead', [{ clientId: 'a', client: 'Lass Natural', n: 1 }]), { title: '1 new lead', body: 'Lass Natural', url: '/results?client=a', tag: 'lead' });
  const m = compose('website', [{ clientId: 'a', client: 'Lass Natural', n: 1 }, { clientId: 'b', client: 'Gable Top Pak', n: 3 }]);
  assert.deepEqual([m.title, m.body, m.url], ['4 website changes to approve', 'Gable Top Pak 3 · Lass Natural 1', '/inbox?tab=website']);
  assert.equal(compose('alert', [{ clientId: 'a', client: 'Lass Natural', n: 1, detail: 'Zero leads yesterday' }]).body, 'Lass Natural: Zero leads yesterday');
  assert.equal(compose('website', [{ clientId: 'a', client: 'A', n: 1 }]).url, '/inbox?tab=website&client=a');
  assert.ok(compose('alert', [{ clientId: 'a', client: 'A', n: 1, detail: 'x'.repeat(500) }]).body.length <= 180);
});
test('the first run sends nothing old, and a long gap looks back one day at most', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  assert.equal(scanWindow(null, now), null);
  assert.equal(scanWindow('nonsense', now), null);
  assert.equal(scanWindow('2026-12-25T09:45:00Z', now).since.toISOString(), '2026-12-25T09:45:00.000Z');
  assert.equal(scanWindow('2026-12-01T00:00:00Z', now).since.toISOString(), '2026-12-24T09:59:55.000Z');
});
test('push goes only to browser makers, never to an address someone made up', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x']) assert.ok(isPushService(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evilnotify.windows.com.co/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'nope']) assert.ok(!isPushService(bad), bad);
});
test('emails stay on unless switched off, and bad saved values are ignored', () => {
  assert.deepEqual(parseEmailSwitches(null), {});
  assert.deepEqual(parseEmailSwitches('{"seo":false,"other":false,"paid":"no"}'), { seo: false });
  assert.deepEqual(parseEmailSwitches('oops'), {});
});
test('devices get a name people recognise', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'), 'Chrome on Android');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1'), 'Safari on iPhone');
  assert.equal(deviceLabel(''), 'Browser');
});
test('everyone can open Settings → Notifications, and the service worker loads without signing in', () => {
  assert.equal(settingsTab('notifications', false), 'notifications');
  assert.ok(settingsGroups(false).some((g) => g.tabs.some((t) => t.id === 'notifications')));
  const matcher = /matcher: \["(.+)"\]/.exec(readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8'))[1].replace(/\\\\/g, '\\');
  assert.ok(!new RegExp(`^${matcher}$`).test('/sw.js'));
  assert.ok(new RegExp(`^${matcher}$`).test('/settings'));
});
