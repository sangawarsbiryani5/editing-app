import { z } from "zod";
import { getAsset, removeAsset } from "@/server/assets";
import { one, q } from "@/server/db";
import { authed, body, HttpError, json } from "@/server/http";

const schema = z.object({ status: z.enum(["done", "failed", "cancelled"]), error: z.string().max(500).optional(), assetId: z.string().optional(), size: z.number().int().optional() });

export const PATCH = authed(async ({ req, params, user }) => {
  const f = await body(req, schema);
  if (f.assetId) await getAsset(f.assetId, user.id);
  const r = await one("update exports set status=$3, error=$4, asset_id=$5, size=$6, finished_at=now() where id=$1 and user_id=$2 returning id", [params.id, user.id, f.status, f.error ?? null, f.assetId ?? null, f.size ?? null]);
  if (!r) throw new HttpError(404, "Export not found");
  return json({ ok: true });
});

export const DELETE = authed(async ({ params, user }) => {
  const e = await one("delete from exports where id=$1 and user_id=$2 returning asset_id", [params.id, user.id]);
  if (!e) throw new HttpError(404, "Export not found");
  if (e.asset_id) await removeAsset(await getAsset(e.asset_id, user.id));
  return json({ ok: true });
});
