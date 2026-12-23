import { nanoid } from "nanoid";
import type { AssetInfo } from "@/lib/types";
import { config } from "./config";
import { one, q } from "./db";
import { HttpError } from "./http";
import { storage } from "./storage";

export type AssetRow = {
  id: string; user_id: string; kind: AssetInfo["kind"]; name: string; mime: string; size: number; status: AssetInfo["status"];
  error: string | null; storage_key: string; upload_id: string | null; part_size: number; variants: Record<string, string>; variant_size: number;
  duration: number | null; width: number | null; height: number | null; fps: number | null; has_audio: boolean; source_asset_id: string | null; created_at: Date;
};

const EXT: Record<string, [AssetInfo["kind"], string]> = {
  mp4: ["video", "video/mp4"], m4v: ["video", "video/mp4"], mov: ["video", "video/quicktime"], webm: ["video", "video/webm"],
  mkv: ["video", "video/x-matroska"], avi: ["video", "video/x-msvideo"], "3gp": ["video", "video/3gpp"],
  jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], png: ["image", "image/png"], webp: ["image", "image/webp"],
  gif: ["image", "image/gif"], avif: ["image", "image/avif"], svg: ["image", "image/svg+xml"],
  mp3: ["audio", "audio/mpeg"], wav: ["audio", "audio/wav"], m4a: ["audio", "audio/mp4"], aac: ["audio", "audio/aac"],
  ogg: ["audio", "audio/ogg"], oga: ["audio", "audio/ogg"], opus: ["audio", "audio/ogg"], flac: ["audio", "audio/flac"], weba: ["audio", "audio/webm"],
  cube: ["lut", "text/plain"],
};

export function classify(name: string) {
  const ext = name.split(".").pop()!.toLowerCase();
  const hit = EXT[ext];
  if (!hit) throw new HttpError(415, `.${ext} files are not supported`);
  return { ext, kind: hit[0], mime: hit[1] };
}

export async function usage(userId: string) {
  return (await one<{ used: number }>("select coalesce(sum(size + variant_size),0)::bigint as used from assets where user_id = $1", [userId]))!.used;
}

export async function getAsset(id: string, userId: string) {
  const a = await one<AssetRow>("select * from assets where id = $1 and user_id = $2", [id, userId]);
  if (!a) throw new HttpError(404, "File not found");
  return a;
}

export async function beginUpload(userId: string, name: string, size: number, isExport = false) {
  const { ext, kind, mime } = classify(name);
  if (size > config.maxUploadBytes) throw new HttpError(413, `Files can be up to ${Math.round(config.maxUploadBytes / 1024 ** 2)} MB`);
  if ((await usage(userId)) + size > config.quotaBytes) throw new HttpError(413, "Not enough storage left. Delete files you no longer need and try again.");
  const id = nanoid(16), key = `${userId}/${id}/original.${ext}`;
  const partSize = Math.max(8 * 1024 ** 2, Math.ceil(size / 9000)); // S3 allows at most 10,000 parts
  const uploadId = await storage().startUpload(key, mime);
  return (await one<AssetRow>(
    "insert into assets (id,user_id,kind,name,mime,size,storage_key,upload_id,part_size) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *",
    [id, userId, isExport ? "export" : kind, name, mime, size, key, uploadId, partSize],
  ))!;
}

export async function removeAsset(a: AssetRow) {
  await q("delete from assets where id = $1", [a.id]);
  if (a.upload_id) await storage().abortUpload(a.storage_key, a.upload_id);
  for (const key of [a.storage_key, ...Object.values(a.variants)]) await storage().remove(key).catch((e) => console.error("could not remove", key, e));
}

export async function enqueue(userId: string, kind: string, assetId: string | null, payload: object = {}) {
  await q("insert into jobs (id, user_id, asset_id, kind, payload) values ($1,$2,$3,$4,$5)", [nanoid(16), userId, assetId, kind, payload]);
}

export function publicAsset(a: AssetRow): AssetInfo {
  return {
    id: a.id, kind: a.kind, name: a.name, mime: a.mime, size: a.size, status: a.status, error: a.error,
    duration: a.duration, width: a.width, height: a.height, fps: a.fps, hasAudio: a.has_audio,
    variants: Object.keys(a.variants), createdAt: a.created_at.toISOString(),
  };
}
