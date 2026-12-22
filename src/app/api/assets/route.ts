import { z } from "zod";
import { beginUpload, publicAsset, type AssetRow } from "@/server/assets";
import { q } from "@/server/db";
import { authed, body, json } from "@/server/http";

export const GET = authed(async ({ user }) => {
  const rows = await q<AssetRow>("select * from assets where user_id = $1 and kind <> 'export' and status <> 'uploading' order by created_at desc limit 1000", [user.id]);
  return json({ assets: rows.map(publicAsset) });
});

const schema = z.object({ name: z.string().min(1).max(255), size: z.number().int().positive(), export: z.boolean().optional() });

export const POST = authed(async ({ req, user }) => {
  const f = await body(req, schema), a = await beginUpload(user.id, f.name, f.size, f.export);
  return json({ id: a.id, partSize: a.part_size });
});
