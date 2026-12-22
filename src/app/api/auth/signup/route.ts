import { z } from "zod";
import { createUser, startSession } from "@/server/auth";
import { one } from "@/server/db";
import { body, clientIp, HttpError, json, open, rateLimit } from "@/server/http";

const schema = z.object({
  name: z.string().trim().min(1, "enter your name").max(80),
  email: z.email("enter a valid email").max(200),
  password: z.string().min(8, "use at least 8 characters").max(200),
});

export const POST = open(async ({ req }) => {
  await rateLimit(`signup:${clientIp(req)}`, 10, 3600);
  const f = await body(req, schema);
  if (await one("select 1 from users where email = $1", [f.email.toLowerCase()])) throw new HttpError(409, "That email already has an account. Sign in instead.");
  await startSession(await createUser(f));
  return json({ ok: true });
});
