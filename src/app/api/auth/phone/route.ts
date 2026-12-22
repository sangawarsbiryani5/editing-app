import { z } from "zod";
import { createUser, startSession } from "@/server/auth";
import { config } from "@/server/config";
import { one } from "@/server/db";
import { body, clientIp, HttpError, json, open, rateLimit } from "@/server/http";
import { twilioVerify } from "@/server/twilio";

const schema = z.object({
  phone: z.string().transform((s) => s.replace(/[\s()-]/g, "")).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "include the country code, for example +91 98765 43210")),
  code: z.string().regex(/^\d{4,10}$/, "enter the digits from the message").optional(),
});

/** Without a code: send one. With a code: check it and sign in. */
export const POST = open(async ({ req }) => {
  if (!config.phone()) throw new HttpError(404, "Phone sign-in is not configured");
  const { phone, code } = await body(req, schema);
  if (!code) {
    await rateLimit(`sms:${clientIp(req)}`, 10, 3600);
    await rateLimit(`sms:${phone}`, 5, 3600);
    await twilioVerify("Verifications", { To: phone, Channel: "sms" });
    return json({ sent: true });
  }
  await rateLimit(`smscheck:${phone}`, 10, 900);
  const r = await twilioVerify("VerificationCheck", { To: phone, Code: code });
  if (r.status !== "approved") throw new HttpError(401, "That code is not right");
  const id = (await one("select id from users where phone = $1", [phone]))?.id ?? (await createUser({ phone }));
  await startSession(id);
  return json({ ok: true });
});
