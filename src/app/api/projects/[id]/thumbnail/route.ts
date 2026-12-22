import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { q } from "@/server/db";
import { authed, HttpError, json } from "@/server/http";
import { getProject } from "@/server/projects";
import { storage } from "@/server/storage";

export const PUT = authed(async ({ req, params, user }) => {
  const p = await getProject(params.id, user.id);
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > 2_000_000) throw new HttpError(413, "Thumbnail is too large");
  const dir = await mkdtemp(path.join(tmpdir(), "thumb-"));
  try {
    const file = path.join(dir, "t.jpg");
    // Re-encoded, so only a real picture can be stored.
    await sharp(buf).resize(640, 640, { fit: "inside" }).jpeg({ quality: 80 }).toFile(file).catch(() => {
      throw new HttpError(400, "Thumbnail is not an image");
    });
    const key = `${user.id}/thumbs/${p.id}-${p.revision}.jpg`;
    await storage().upload(key, file, "image/jpeg");
    await q("update projects set thumbnail_key = $2 where id = $1", [p.id, key]);
    if (p.thumbnail_key && p.thumbnail_key !== key) await storage().remove(p.thumbnail_key);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return json({ ok: true });
});
