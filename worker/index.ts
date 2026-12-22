import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AssetRow } from "../src/server/assets";
import { one, pool, q } from "../src/server/db";
import { loadEnv } from "../src/server/env-file";
import { storage } from "../src/server/storage";
import { derive, ingest, sizeOf, Unreadable } from "./media";

loadEnv();

const MIME: Record<string, string> = { mp4: "video/mp4", m4a: "audio/mp4", jpg: "image/jpeg", webp: "image/webp", png: "image/png", json: "application/json" };
const ext = (f: string) => f.split(".").pop()!;
let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

/** Takes one job. SKIP LOCKED lets any number of workers share the queue. A job whose worker died is taken again after two minutes. */
const claim = () =>
  one(`update jobs set status='running', attempts=attempts+1, heartbeat_at=now()
       where id = (select id from jobs where (status='queued' and run_after <= now()) or (status='running' and heartbeat_at < now() - interval '2 minutes')
                   order by run_after limit 1 for update skip locked)
       returning *`);

async function work(job: any) {
  // Only reached when earlier runs died without reporting, for example by running out of memory.
  if (job.attempts > job.max_attempts) throw new Error("the worker stopped several times on this file");
  const asset = await one<AssetRow>("select * from assets where id=$1", [job.asset_id]);
  if (!asset) return;
  const dir = await mkdtemp(path.join(tmpdir(), "studio-"));
  try {
    const src = path.join(dir, `original.${ext(asset.storage_key)}`), outDir = path.join(dir, "out");
    await mkdir(outDir);
    if (job.kind === "derive") {
      const from = await one<AssetRow>("select * from assets where id=$1 and user_id=$2", [job.payload.from, job.user_id]);
      if (!from) throw new Error("the source file was deleted");
      const input = path.join(dir, `source.${ext(from.storage_key)}`);
      await storage().download(from.storage_key, input);
      await derive(job.payload.op, input, src, dir);
      await storage().upload(asset.storage_key, src, asset.mime);
      await q("update assets set size=$2 where id=$1", [asset.id, await sizeOf(src)]);
    } else {
      await storage().download(asset.storage_key, src);
    }
    const { variants, info } = await ingest(asset.kind, src, outDir);
    const keys: Record<string, string> = {};
    let total = 0;
    for (const [name, file] of Object.entries(variants)) {
      const local = path.join(outDir, file), key = path.posix.join(path.posix.dirname(asset.storage_key), file);
      total += await sizeOf(local);
      await storage().upload(key, local, MIME[ext(file)]);
      keys[name] = key;
    }
    const done = await one("update assets set status='ready', error=null, variants=$2, variant_size=$3, duration=$4, width=$5, height=$6, fps=$7, has_audio=$8 where id=$1 returning id", [
      asset.id, keys, total, info.duration, info.width, info.height, info.fps, info.hasAudio,
    ]);
    // Deleted while this ran: clean up what was just written.
    if (!done) for (const k of [asset.storage_key, ...Object.values(keys)]) await storage().remove(k);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function loop() {
  while (!stopping) {
    const job = await claim().catch((e) => (console.error("queue", e.message), null));
    if (!job) {
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }
    const beat = setInterval(() => q("update jobs set heartbeat_at=now() where id=$1", [job.id]).catch(() => {}), 20_000);
    const t = Date.now();
    try {
      await work(job);
      await q("update jobs set status='done', finished_at=now() where id=$1", [job.id]);
      console.log(job.kind, job.payload.op ?? "", job.asset_id, `${((Date.now() - t) / 1000).toFixed(1)}s`);
    } catch (e: any) {
      const last = e instanceof Unreadable || job.attempts >= job.max_attempts, msg = String(e.message ?? e).slice(0, 500);
      console.error("job", job.id, `attempt ${job.attempts}`, msg);
      await q("update jobs set status=$2, error=$3, run_after=now() + make_interval(secs => $4), finished_at=case when $2='failed' then now() end where id=$1", [
        job.id, last ? "failed" : "queued", msg, 5 * 4 ** job.attempts,
      ]);
      if (last) await q("update assets set status='failed', error='This file could not be read. It may be damaged or in an unusual format.' where id=$1", [job.asset_id]);
    } finally {
      clearInterval(beat);
    }
  }
}

/** Uploads abandoned for two days free their space. */
async function sweep() {
  const old = await q<AssetRow>("delete from assets where status='uploading' and created_at < now() - interval '2 days' returning *");
  for (const a of old) if (a.upload_id) await storage().abortUpload(a.storage_key, a.upload_id).catch(() => {});
  await q("delete from jobs where status='done' and finished_at < now() - interval '7 days'");
}

const n = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 2);
console.log(`worker started, ${n} jobs at a time`);
const timer = setInterval(() => !stopping && sweep().catch(console.error), 3600_000);
await Promise.all(Array.from({ length: n }, loop));
clearInterval(timer);
await pool().end();
