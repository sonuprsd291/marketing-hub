import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const file = new URL('../data/existing-clients.json', import.meta.url);
const definitions = JSON.parse(await readFile(file, 'utf8').catch(() => { console.error('Create data/existing-clients.json first (copy data/existing-clients.example.json).'); process.exit(1); }));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const connection = await pool.connect();
const hostname = value => {
  try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};
try {
  await connection.query('BEGIN');
  const existing = (await connection.query('select id,name,website from clients')).rows;
  for (const c of definitions) {
    const match = existing.find(x => x.name.toLowerCase() === c.name.toLowerCase() || hostname(x.website) === hostname(c.website));
    if (match) { console.log(`Kept existing client: ${match.name}`); continue; }
    await connection.query(`insert into clients
      (name,website,industry,currency,gsc_site_url,ga4_property_id,meta_ad_account_id,google_ads_customer_id,goals,brand_voice,active,auto_send_reports,auto_publish_social)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,false,false)`,
      [c.name,c.website,c.industry,c.currency,c.gscSiteUrl,c.ga4PropertyId,c.metaAdAccountId,c.googleAdsCustomerId,c.goals,c.brandVoice]);
    console.log(`Added client: ${c.name}`);
  }
  // Keep sample data available for reference, outside active-client trial summaries.
  await connection.query("update clients set active=false,auto_send_reports=false,auto_publish_social=false where name like 'Demo —%' ");
  await connection.query('COMMIT');
} catch (error) { await connection.query('ROLLBACK'); throw error; }
finally { connection.release(); await pool.end(); }
