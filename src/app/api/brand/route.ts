import { z } from "zod";
import { getAsset } from "@/server/assets";
import { one, q } from "@/server/db";
import { authed, body, json } from "@/server/http";

export const GET = authed(async ({ user }) => {
  const b = await one("select * from brand_kits where user_id = $1", [user.id]);
  return json({ colors: b?.colors ?? [], headingFont: b?.heading_font ?? "Poppins", bodyFont: b?.body_font ?? "Poppins", logoAssetId: b?.logo_asset_id ?? null });
});

const schema = z.object({
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(24), headingFont: z.string().max(60), bodyFont: z.string().max(60), logoAssetId: z.string().nullable(),
});

export const PUT = authed(async ({ req, user }) => {
  const f = await body(req, schema);
  if (f.logoAssetId) await getAsset(f.logoAssetId, user.id);
  await q(
    `insert into brand_kits values ($1,$2,$3,$4,$5)
     on conflict (user_id) do update set colors=$2, heading_font=$3, body_font=$4, logo_asset_id=$5`,
    [user.id, JSON.stringify(f.colors), f.headingFont, f.bodyFont, f.logoAssetId],
  );
  return json({ ok: true });
});
