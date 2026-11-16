import 'dotenv/config';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {drizzle} from 'drizzle-orm/node-postgres';
import {migrate} from 'drizzle-orm/node-postgres/migrator';

const folder=fileURLToPath(new URL('../drizzle/',import.meta.url));
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const connection=await pool.connect();
try {
  await connection.query('begin');
  await connection.query("select pg_advisory_xact_lock(hashtext('marketing-hub-reporting-migration-repair'))");
  const {rows:[tables]}=await connection.query("select to_regclass('public.clients') as clients,to_regclass('drizzle.__drizzle_migrations') as journal");
  if(tables.clients&&tables.journal){
    const journal=JSON.parse(await fs.readFile(folder+'meta/_journal.json','utf8'));
    const initial=journal.entries.find(e=>e.idx===0);
    const reporting=journal.entries.find(e=>e.tag==='0001_spotty_frank_castle');
    const {rows}=await connection.query('select created_at from drizzle.__drizzle_migrations');
    const applied=new Set(rows.map(r=>Number(r.created_at)));
    if(reporting&&!applied.has(reporting.when)&&applied.has(initial.when)){
      const existing=await connection.query("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='clients' and column_name='business_type'");
      // Earlier local releases applied this additive migration outside Drizzle.
      // Repair only that known migration, after checking the resulting schema.
      if(existing.rows[0].n){
        if(rows.some(r=>Number(r.created_at)>reporting.when))throw Error('Reporting migration history is inconsistent. No repair was applied.');
        const sql=await fs.readFile(folder+reporting.tag+'.sql','utf8');
        await connection.query(sql.replaceAll('ADD COLUMN ', 'ADD COLUMN IF NOT EXISTS '));
        const expected=[['campaign_stats','purchases','double precision','NO'],['campaign_stats','purchase_revenue','double precision','NO'],['metrics_daily','purchases','double precision','NO'],['metrics_daily','purchase_revenue','double precision','NO'],['clients','business_type','text','NO'],['clients','reporting','jsonb','YES']];
        const columns=(await connection.query("select table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema='public' and table_name in ('clients','metrics_daily','campaign_stats')")).rows;
        for(const [table,name,type,nullable] of expected)if(!columns.some(c=>c.table_name===table&&c.column_name===name&&c.data_type===type&&c.is_nullable===nullable))throw Error(`Cannot reconcile ${table}.${name}; its schema differs from the reporting migration.`);
        for (const col of columns.filter(c => expected.some(([t,n]) => t === c.table_name && n === c.column_name))) {
          if (col.column_name === 'business_type' && col.column_default !== "'lead_gen'::text") throw Error('Cannot reconcile the business_type default.');
          if (['purchases','purchase_revenue'].includes(col.column_name) && !/^'?0'?(?:::double precision)?$/.test(col.column_default ?? '')) throw Error('Cannot reconcile purchase metric defaults.');
        }
        await connection.query('insert into drizzle.__drizzle_migrations (hash,created_at) values ($1,$2)',[createHash('sha256').update(sql).digest('hex'),reporting.when]);
        console.log('Reconciled the previously applied reporting migration.');
      }
    }
  }
  await connection.query('commit');
  await migrate(drizzle(pool),{migrationsFolder:folder});
  console.log('Database migrations complete.');
} catch(error) {await connection.query('rollback').catch(()=>{});console.error(error instanceof Error?error.message:'Migration failed.');process.exitCode=1;}
finally {connection.release();await pool.end();}
