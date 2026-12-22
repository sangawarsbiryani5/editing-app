import { z } from "zod";
import { hashPassword, sha, startSession, token } from "@/server/auth";
import { config } from "@/server/config";
import { one, q } from "@/server/db";
import { body, clientIp, HttpError, json, open, rateLimit } from "@/server/http";
import { APP_NAME } from "@/lib/brand";

const schema = z.union([
  z.object({ token: z.string(), password: z.string().min(8, "use at least 8 characters").max(200) }),
  z.object({ email: z.email() }),
]);

export const POST = open(async ({ req }) => {
  if (!config.mail()) throw new HttpError(404, "Password reset email is not configured");
  await rateLimit(`reset:${clientIp(req)}`, 10, 3600);
  const f = await body(req, schema);
  if ("token" in f) {
    const r = await one("delete from password_resets where token_hash = $1 and expires_at > now() returning user_id", [sha(f.token)]);
    if (!r) throw new HttpError(400, "This link has expired. Request a new one.");
    await q("update users set password_hash = $2 where id = $1", [r.user_id, await hashPassword(f.password)]);
    await q("delete from sessions where user_id = $1", [r.user_id]);
    await startSession(r.user_id);
    return json({ ok: true });
  }
  const email = f.email.toLowerCase();
  await rateLimit(`reset:${email}`, 3, 3600);
  const u = await one("select id from users where email = $1", [email]);
  if (u) {
    const t = token();
    await q("insert into password_resets values ($1, $2, now() + interval '1 hour')", [sha(t), u.id]);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.MAIL_FROM, to: email, subject: `Reset your ${APP_NAME} password`,
        text: `Open this link within one hour to choose a new password:\n\n${config.appUrl}/reset?token=${t}\n\nIf you did not ask for this, ignore this email.`,
      }),
    });
    if (!res.ok) console.error("resend", res.status, await res.text());
  }
  return json({ sent: true });
});
