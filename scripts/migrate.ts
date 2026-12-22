import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { loadEnv } from "../src/server/env-file";

loadEnv();
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  // One migrator at a time, so several app instances can start together.
  await client.query("select pg_advisory_lock(727274)");
  await client.query("create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await client.query("select name from migrations")).rows.map((r) => r.name));
  const dir = path.join(process.cwd(), "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await client.query("begin");
    try {
      await client.query(await readFile(path.join(dir, name), "utf8"));
      await client.query("insert into migrations (name) values ($1)", [name]);
      await client.query("commit");
      console.log("applied", name);
    } catch (e) {
      await client.query("rollback");
      throw e;
    }
  }
  console.log("database is up to date");
} finally {
  await client.end();
}
