import { getAsset, type AssetRow } from "@/server/assets";
import { authed, HttpError, json } from "@/server/http";
import { storage } from "@/server/storage";

function check(a: AssetRow, raw: string) {
  const n = Number(raw);
  if (!a.upload_id) throw new HttpError(409, "This upload has already finished");
  if (!Number.isInteger(n) || n < 1 || n > Math.ceil(a.size / a.part_size)) throw new HttpError(400, "Bad part number");
  return n;
}

/** Where to PUT this part: a presigned bucket URL, or this same route for local storage. */
export const GET = authed(async ({ params, user }) => {
  const a = await getAsset(params.id, user.id), n = check(a, params.n);
  return json({ url: (await storage().partUrl(a.storage_key, a.upload_id!, n)) ?? `/api/assets/${a.id}/parts/${n}` });
}, 1200);

export const PUT = authed(async ({ req, params, user }) => {
  const a = await getAsset(params.id, user.id), n = check(a, params.n);
  if (!req.body) throw new HttpError(400, "Part is empty");
  await storage().writePart(a.storage_key, a.upload_id!, n, req.body, a.part_size);
  return json({ ok: true });
}, 1200);
