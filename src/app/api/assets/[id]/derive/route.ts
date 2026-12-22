import { nanoid } from "nanoid";
import { z } from "zod";
import { enqueue, getAsset, publicAsset, usage } from "@/server/assets";
import { config } from "@/server/config";
import { q } from "@/server/db";
import { authed, body, HttpError, json, rateLimit } from "@/server/http";

const LABEL = { reverse: "reversed", stabilize: "stabilized", denoise: "noise removed", enhance: "enhanced audio", audio: "audio" } as const;

/** Starts a background FFmpeg job that makes a new file from an existing one. */
export const POST = authed(async ({ req, params, user }) => {
  const { op } = await body(req, z.object({ op: z.enum(["reverse", "stabilize", "denoise", "enhance", "audio"]) }));
  await rateLimit(`derive:${user.id}`, 60, 3600);
  const a = await getAsset(params.id, user.id);
  if (a.status !== "ready") throw new HttpError(409, "The file is still being prepared");
  if (a.kind !== "video" && (a.kind !== "audio" || op === "stabilize")) throw new HttpError(400, "This tool does not work on that kind of file");
  if (op !== "reverse" && op !== "stabilize" && !a.has_audio) throw new HttpError(400, "This clip has no sound");
  if ((await usage(user.id)) + a.size > config.quotaBytes) throw new HttpError(413, "Not enough storage left for the new file");
  const id = nanoid(16), video = a.kind === "video" && op !== "audio", ext = video ? "mp4" : "m4a";
  const name = `${a.name.replace(/\.\w+$/, "")} (${LABEL[op]}).${ext}`;
  await q("insert into assets (id,user_id,kind,name,mime,size,status,storage_key,source_asset_id) values ($1,$2,$3,$4,$5,1,'processing',$6,$7)", [
    id, user.id, video ? "video" : "audio", name.slice(-255), video ? "video/mp4" : "audio/mp4", `${user.id}/${id}/original.${ext}`, a.id,
  ]);
  await enqueue(user.id, "derive", id, { op, from: a.id });
  return json(publicAsset(await getAsset(id, user.id)));
});
