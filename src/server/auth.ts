import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { nanoid } from "nanoid";
import { cookies, headers } from "next/headers";
import { config } from "./config";
import { one, q } from "./db";

export type User = {
  id: string; email: string | null; phone: string | null; name: string; role: "user" | "admin"; plan: string;
  settings: Record<string, any>; has_password: boolean;
};

const COOKIE = "session", DAYS = 30;
const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>;
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await scryptAsync(pw, salt, 32, PARAMS)).toString("base64")}`;
}

// Compared against when the account does not exist, so response time does not reveal which emails are registered.
const DUMMY = `${Buffer.alloc(16).toString("base64")}.${Buffer.alloc(32).toString("base64")}`;

export async function checkPassword(pw: string, stored: string | null | undefined) {
  const [salt, want] = (stored ?? DUMMY).split(".").map((s) => Buffer.from(s, "base64"));
  return timingSafeEqual(await scryptAsync(pw, salt, 32, PARAMS), want) && !!stored;
}

export async function startSession(userId: string) {
  const t = token();
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? "";
  await q("delete from sessions where expires_at < now()");
  await q("insert into sessions (token_hash, user_id, user_agent, expires_at) values ($1,$2,$3, now() + make_interval(days => $4))", [sha(t), userId, ua, DAYS]);
  (await cookies()).set(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: config.appUrl.startsWith("https:"), path: "/", maxAge: DAYS * 86400 });
}

export async function endSession() {
  const jar = await cookies(), t = jar.get(COOKIE)?.value;
  if (t) await q("delete from sessions where token_hash = $1", [sha(t)]);
  jar.delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  return one<User>(
    `select u.id, u.email, u.phone, u.name, u.role, u.plan, u.settings, u.password_hash is not null as has_password
     from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()`,
    [sha(t)],
  );
}

export async function createUser(f: { email?: string; phone?: string; name?: string; password?: string; googleSub?: string }) {
  const id = nanoid(16);
  await q("insert into users (id, email, phone, name, password_hash, google_sub) values ($1,$2,$3,$4,$5,$6)", [
    id, f.email?.toLowerCase() ?? null, f.phone ?? null, f.name ?? "", f.password ? await hashPassword(f.password) : null, f.googleSub ?? null,
  ]);
  return id;
}
