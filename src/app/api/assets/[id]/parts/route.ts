import { getAsset } from "@/server/assets";
import { authed, HttpError, json } from "@/server/http";
import { storage } from "@/server/storage";

/** Which parts have arrived, so an interrupted upload can continue where it stopped. */
export const GET = authed(async ({ params, user }) => {
  const a = await getAsset(params.id, user.id);
  if (!a.upload_id) throw new HttpError(409, "This upload has already finished");
  return json({ partSize: a.part_size, size: a.size, parts: await storage().parts(a.storage_key, a.upload_id) });
}, 1200);
