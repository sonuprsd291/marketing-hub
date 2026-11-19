/**
 * Create or reset a login.
 *   npm run create-user -- you@agency.com 'StrongPassword' "Your Name"
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { count, sql } from "drizzle-orm";
import { db, users } from "../lib/db";

async function main() {
  const [email, password, name] = process.argv.slice(2);
  if (!email || !password) {
    console.error("Usage: npm run create-user -- <email> <password> [name]");
    process.exit(1);
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const [{total}]=await db.select({total:count()}).from(users);
  await db
    .insert(users)
    .values({ email: email.toLowerCase(), passwordHash, name, role:total===0?"owner":"viewer" })
    .onConflictDoUpdate({ target: users.email, set: { passwordHash, name, sessionVersion:sql`${users.sessionVersion}+1` } });
  console.log(`✔ User ${email} ready`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
