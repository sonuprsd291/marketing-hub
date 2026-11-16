import 'dotenv/config';
import fs from 'node:fs/promises';
import {Pool} from 'pg';
// Additive, repeatable migration for existing installations (no data is removed).
const sql=await fs.readFile(new URL('../drizzle/0001_spotty_frank_castle.sql',import.meta.url),'utf8');
const pool=new Pool({connectionString:process.env.DATABASE_URL});const client=await pool.connect();
try { await client.query('begin');await client.query(sql.replaceAll('ADD COLUMN ', 'ADD COLUMN IF NOT EXISTS '));await client.query('commit');console.log('Client reporting schema is ready.'); }
catch(e){await client.query('rollback');throw e;}finally{client.release();await pool.end();}
