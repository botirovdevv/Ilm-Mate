// Postgres extensions the schema needs. Runs before `drizzle-kit push` (see `pnpm db:push`).
// pgvector must be installed on the server (macOS: `brew install pgvector`; Debian/Ubuntu: `apt install postgresql-<ver>-pgvector`).
import "dotenv/config";
import pg from "pg";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("CREATE EXTENSION IF NOT EXISTS vector");
  const { rows } = await client.query<{ extversion: string }>("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  console.log(`pgvector ${rows[0]?.extversion ?? "?"} ready`);
} catch (e) {
  console.error("Could not enable the pgvector extension (needed by notebook_chunks.embedding):", (e as Error).message);
  console.error("Install pgvector for this Postgres server, or run `CREATE EXTENSION vector` as a superuser.");
  process.exitCode = 1;
} finally {
  await client.end();
}
