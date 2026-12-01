// Gives a user a platform role from the command line (first admin on a fresh database, emergencies).
//   pnpm make-admin <username>              → admin
//   pnpm make-admin <username> moderator    → moderator (also: teacher, student to take staff rights away)
// Uses DATABASE_URL from .env. Written to the moderation audit log with no actor (actor = CLI).
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const ROLES = ["admin", "moderator", "teacher", "student"] as const;
type Role = (typeof ROLES)[number];

async function main() {
  const [rawName, rawRole = "admin"] = process.argv.slice(2).filter((a) => a !== "--");
  if (!rawName || !ROLES.includes(rawRole as Role)) {
    console.error(`usage: pnpm make-admin <username> [${ROLES.join("|")}]`);
    process.exitCode = 2;
    return;
  }
  const username = rawName.replace(/^@/, "").toLowerCase();
  const role = rawRole as Role;
  const u = await db.query.users.findFirst({ where: eq(schema.users.username, username) });
  if (!u) {
    console.error(`no user "${username}" (they must sign in once first)`);
    process.exitCode = 1;
    return;
  }
  if (u.role === "bot") {
    console.error(`"${username}" is a bot`);
    process.exitCode = 1;
    return;
  }
  if (u.role === role) {
    console.log(`${username} is already ${role}`);
    return;
  }
  await db.update(schema.users).set({ role }).where(eq(schema.users.id, u.id));
  await db.insert(schema.moderationLog).values({ actorId: null, action: "role.set", targetType: "user", targetId: u.id, userId: u.id, details: { from: u.role, to: role, via: "cli" } });
  console.log(`${username}: ${u.role} → ${role}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
