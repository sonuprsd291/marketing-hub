import 'dotenv/config';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));
const directory = path.join(root, '.local-trial');
const stateFile = path.join(directory, 'state.json');
async function save(state) {
  await mkdir(directory, { recursive: true });
  const temporary = stateFile + '.tmp';
  await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(temporary, stateFile);
}
const mode = process.argv[2] || 'status';
let state;
try { state = JSON.parse(await readFile(stateFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
if (mode === 'init') {
  state ??= { startedAt: new Date().toISOString(), endsAt: new Date(Date.now() + 30 * 86400000).toISOString(), jobs: {}, lastStatus: 'Waiting for Google or Meta connection' };
  await save(state);
  console.log(JSON.stringify(state, null, 2));
} else if (mode === 'status') {
  console.log(JSON.stringify(state ?? { lastStatus: 'Trial not started' }, null, 2));
} else if (mode === 'tick') {
  if (!state || Date.now() >= Date.parse(state.endsAt)) {
    console.log('Trial has ended or has not been started; no jobs were run.');
    process.exit(0);
  }
  async function appReady() {
    try { return (await fetch('http://127.0.0.1:3000/login', { signal: AbortSignal.timeout(5000) })).ok; } catch { return false; }
  }
  if (!(await appReady())) {
    await mkdir(directory, { recursive: true });
    const log = await open(path.join(directory, 'app.log'), 'a');
    const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3000'], {
      cwd: root, detached: true, stdio: ['ignore', log.fd, log.fd], env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    });
    child.unref(); await log.close();
    // The next scheduled tick can retry if this server takes longer to start.
    for (let i = 0; i < 12; i++) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (await appReady()) break;
    }
    if (!(await appReady())) { state.lastStatus = 'Local app is starting or unavailable'; await save(state); process.exit(0); }
  }
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const lock = await client.query('select pg_try_advisory_lock(84350119) as acquired');
    if (!lock.rows[0].acquired) process.exitCode = 0;
    else {
      const connected = await client.query("select exists(select 1 from integrations where (provider='google' and refresh_token is not null) or (provider='meta' and access_token is not null)) as ready");
      if (!process.env.CRON_SECRET) {
        state.lastStatus = 'CRON_SECRET is missing';
      } else {
        const now = new Date();
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now).map(p => [p.type, p.value]));
        const day = `${parts.year}-${parts.month}-${parts.day}`;
        const plans = [['daily', day, Number(parts.hour) >= 7], ['publish', String(Math.floor(Date.now() / 900000)), true], ['editorial', String(Math.floor(Date.now() / 900000)), true], ['evening', day, Number(parts.hour) >= 19], ['weekly', day, parts.weekday === 'Mon' && Number(parts.hour) >= 9], ['monthly', `${parts.year}-${parts.month}`, Number(parts.day) >= 4 && Number(parts.hour) >= 9]];
        for (const [job, key, due] of plans) {
          if (!due || state.jobs[job] === key) continue;
          if (job !== 'editorial' && !connected.rows[0].ready && !process.env.META_ACCESS_TOKEN) continue;
          if (job === 'weekly' || job === 'monthly') {
            const coverage = await client.query('select exists(select 1 from metrics_daily m join clients c on c.id=m.client_id where c.active and m.date >= current_date - 7) as ready');
            if (!coverage.rows[0].ready) continue;
          }
          try {
            const response = await fetch(`http://127.0.0.1:3000/api/cron/${job}`, {
              method: 'POST', headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(300000),
            });
            const result = await response.json();
            console.log(JSON.stringify({ at: new Date().toISOString(), job, status: result.status, message: result.message }));
            state.lastStatus = `${job}: ${result.status ?? response.status}`;
            // Partial runs are visible in Automation; retry them manually after resolving errors.
            if (response.ok) state.jobs[job] = key;
          } catch { state.lastStatus = `${job}: could not reach the local app`; }
          await save(state);
        }
      }
      state.lastCheckedAt = new Date().toISOString();
      await save(state);
    }
  } finally { await client.end(); }
} else throw new Error('Use init, status or tick');
