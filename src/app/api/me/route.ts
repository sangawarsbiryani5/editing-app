import { z } from "zod";
import { checkPassword, hashPassword, startSession } from "@/server/auth";
import { usage } from "@/server/assets";
import { config } from "@/server/config";
import { one, q } from "@/server/db";
import { authed, body, HttpError, json, rateLimit } from "@/server/http";

export const GET = authed(async ({ user: u }) =>
  json({
    id: u.id, email: u.email, phone: u.phone, name: u.name, plan: u.plan, settings: u.settings, hasPassword: u.has_password,
    used: await usage(u.id), quota: config.quotaBytes,
  }),
);

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  settings: z.object({ theme: z.enum(["dark", "light"]).optional() }).optional(),
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().min(8, "use at least 8 characters").max(200).optional(),
});

export const PATCH = authed(async ({ req, user }) => {
  const f = await body(req, schema);
  if (f.name) await q("update users set name = $2 where id = $1", [user.id, f.name]);
  if (f.settings) await q("update users set settings = settings || $2 where id = $1", [user.id, f.settings]);
  if (f.newPassword) {
    await rateLimit(`pw:${user.id}`, 10, 900);
    const row = await one("select password_hash from users where id = $1", [user.id]);
    if (row.password_hash && !(await checkPassword(f.currentPassword ?? "", row.password_hash))) throw new HttpError(401, "Current password is incorrect");
    await q("update users set password_hash = $2 where id = $1", [user.id, await hashPassword(f.newPassword)]);
    await q("delete from sessions where user_id = $1", [user.id]); // signs out every other device
    await startSession(user.id);
  }
  return json({ ok: true });
});
