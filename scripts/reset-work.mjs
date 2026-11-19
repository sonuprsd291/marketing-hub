// Start-blank reset: removes saved opportunities, tasks, drafts, article queue, unpublished social posts, alerts and reports.
// KEEPS clients, connections, metrics, settings, AI keys, team and automation preferences.
// Usage:  node scripts/reset-work.mjs            -> dry run (counts only, nothing changes)
//         node scripts/reset-work.mjs --confirm  -> backs up to .local-trial/, then deletes in one transaction
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const confirm = process.argv.includes('--confirm');
const targets = [
  ['content_ideas (opportunities, tasks, article/refresh/CTR/ad-copy/GBP drafts)', 'select * from content_ideas', 'delete from content_ideas'],
  ['editorial_entries (article queue)', 'select * from editorial_entries', 'delete from editorial_entries'],
  ["social_posts (draft/scheduled/failed; published kept)", "select * from social_posts where status in ('draft','scheduled','failed')", "delete from social_posts where status in ('draft','scheduled','failed')"],
  ['alerts', 'select * from alerts', 'delete from alerts'],
  ['reports', 'select * from reports', 'delete from reports'],
  ['ctr_auto_runs (CTR automation history)', 'select * from ctr_auto_runs', 'delete from ctr_auto_runs'],
];
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const backup = {};
  for (const [label, select] of targets) {
    const { rows } = await client.query(select);
    backup[label] = rows;
    console.log(`${String(rows.length).padStart(6)}  ${label}`);
  }
  const { rows: [kept] } = await client.query('select (select count(*) from clients) as clients, (select count(*) from site_connections) as connections');
  console.log(`\nKept: ${kept.clients} clients, ${kept.connections} website connections, metrics, settings, AI keys, automation preferences.`);
  if (!confirm) { console.log('\nDry run only. Re-run with --confirm to back up and delete.'); process.exit(0); }
  const dir = path.join(process.cwd(), '.local-trial');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `reset-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await fs.writeFile(file, JSON.stringify(backup), { mode: 0o600 });
  await client.query('begin');
  for (const [, , del] of targets) await client.query(del);
  await client.query('commit');
  console.log(`\nDone. Backup of removed rows: ${file}`);
} catch (e) {
  try { await client.query('rollback'); } catch {}
  console.error('Reset failed, nothing was deleted:', e.message);
  process.exitCode = 1;
} finally { await client.end(); }
