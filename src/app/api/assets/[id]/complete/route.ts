import { enqueue, getAsset, publicAsset, removeAsset } from "@/server/assets";
import { q } from "@/server/db";
import { authed, HttpError, json } from "@/server/http";
import { storage } from "@/server/storage";

export const POST = authed(async ({ params, user }) => {
  const a = await getAsset(params.id, user.id);
  if (!a.upload_id) return json(publicAsset(a)); // a retry of a request that already succeeded
  const parts = await storage().parts(a.storage_key, a.upload_id);
  const got = parts.reduce((s, p) => s + p.size, 0);
  if (parts.length !== Math.ceil(a.size / a.part_size) || got !== a.size) {
    // With presigned URLs the bucket accepts any part size, so an oversized upload is caught here.
    if (got > a.size) {
      await removeAsset(a);
      throw new HttpError(413, "The upload was larger than announced");
    }
    throw new HttpError(409, "Some parts are missing", { parts: parts.map((p) => p.n) });
  }
  const size = await storage().finishUpload(a.storage_key, a.upload_id);
  const plain = a.kind === "export" || a.kind === "lut";
  await q("update assets set upload_id = null, size = $2, status = $3 where id = $1", [a.id, size, plain ? "ready" : "processing"]);
  if (!plain) await enqueue(user.id, "ingest", a.id);
  return json(publicAsset(await getAsset(a.id, user.id)));
});
