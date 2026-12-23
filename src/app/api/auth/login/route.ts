import { z } from "zod";
import { checkPassword, startSession } from "@/server/auth";
import { one } from "@/server/db";
import { body, clientIp, HttpError, json, open, rateLimit } from "@/server/http";

const schema = z.object({ email: z.string().max(200), password: z.string().max(200) });

export const POST = open(async ({ req }) => {
  const f = await body(req, schema), email = f.email.trim().toLowerCase();
  await rateLimit(`login:${clientIp(req)}`, 30, 900);
  await rateLimit(`login:${email}`, 10, 900);
  const u = await one("select id, password_hash from users where email = $1", [email]);
  if (!(await checkPassword(f.password, u?.password_hash))) throw new HttpError(401, "Email or password is incorrect");
  await startSession(u!.id);
  return json({ ok: true });
});
