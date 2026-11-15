/**
 * Create or reset a login.
 *   npm run create-user -- you@agency.com 'StrongPassword' "Your Name"
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { db, users } from "../lib/db";

async function main() {
  const [email, password, name] = process.argv.slice(2);
  if (!email || !password) {
    console.error("Usage: npm run create-user -- <email> <password> [name]");
    process.exit(1);
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await db
    .insert(users)
    .values({ email: email.toLowerCase(), passwordHash, name })
    .onConflictDoUpdate({ target: users.email, set: { passwordHash, name } });
  console.log(`✔ User ${email} ready`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
