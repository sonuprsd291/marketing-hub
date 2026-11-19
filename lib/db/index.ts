import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  pool?: Pool;
  db?: NodePgDatabase<typeof schema>;
  dbSchema?: typeof schema;
};

function create() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }
  const pool = globalForDb.pool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  globalForDb.pool = pool;
  return drizzle(pool, { schema });
}

/** Lazily created so `next build` never needs a database. */
export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_t, prop) {
    // Rebuild when the schema module is reloaded (dev hot reload), so new tables are visible without a restart.
    if (!globalForDb.db || globalForDb.dbSchema !== schema) { globalForDb.db = create(); globalForDb.dbSchema = schema; }
    return Reflect.get(globalForDb.db, prop, globalForDb.db);
  },
});

export * from "./schema";
