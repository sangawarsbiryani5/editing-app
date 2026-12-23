import { z } from "zod";
import { getAsset, publicAsset, removeAsset } from "@/server/assets";
import { q } from "@/server/db";
import { authed, body, json } from "@/server/http";

export const GET = authed(async ({ params, user }) => json(publicAsset(await getAsset(params.id, user.id))));

export const PATCH = authed(async ({ req, params, user }) => {
  const { name } = await body(req, z.object({ name: z.string().trim().min(1).max(255) }));
  await getAsset(params.id, user.id);
  await q("update assets set name = $2 where id = $1", [params.id, name]);
  return json({ ok: true });
});

export const DELETE = authed(async ({ params, user }) => {
  await removeAsset(await getAsset(params.id, user.id));
  return json({ ok: true });
});
