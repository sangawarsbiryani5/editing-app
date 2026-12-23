import { NextRequest, NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { currentUser, type User } from "./auth";
import { config } from "./config";
import { one } from "./db";

export class HttpError extends Error {
  constructor(public status: number, message: string, public data?: Record<string, unknown>) {
    super(message);
  }
}

export const json = (data: unknown, init?: ResponseInit) => NextResponse.json(data, init);

export function clientIp(req: NextRequest) {
  // Vercel and most load balancers append the address they saw, so the last entry is the trustworthy one.
  return req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}

/** Fixed-window limiter kept in PostgreSQL, so every app instance shares the same counts. */
export async function rateLimit(key: string, max: number, seconds: number) {
  const r = await one<{ count: number; wait: number }>(
    `insert into rate_limits (key, count, resets_at) values ($1, 1, now() + make_interval(secs => $2))
     on conflict (key) do update set
       count = case when rate_limits.resets_at < now() then 1 else rate_limits.count + 1 end,
       resets_at = case when rate_limits.resets_at < now() then excluded.resets_at else rate_limits.resets_at end
     returning count, ceil(extract(epoch from resets_at - now()))::int as wait`,
    [key, seconds],
  );
  if (r!.count > max) throw new HttpError(429, `Too many attempts. Try again in ${Math.max(1, Math.ceil(r!.wait / 60))} min.`);
}

function checkOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // Not a browser. Browsers always send Origin on these methods.
  if (origin === config.appUrl) return;
  // Some proxies (GitHub Codespaces) rewrite Origin and Host together, so either host may match. A page on another site controls neither.
  const from = URL.canParse(origin) ? new URL(origin).host : null;
  if (!from || (from !== req.headers.get("x-forwarded-host") && from !== req.headers.get("host"))) throw new HttpError(403, "Request came from another site");
}

type Ctx = { params: Promise<any> };
type Args<U> = { req: NextRequest; params: Record<string, string>; user: U };

function wrap<U>(getUser: () => Promise<U>, fn: (a: Args<U>) => Promise<Response>) {
  return async (req: NextRequest, ctx: Ctx) => {
    try {
      checkOrigin(req);
      const user = await getUser();
      return await fn({ req, params: (await ctx.params) ?? {}, user });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.data }, { status: e.status });
      if (e instanceof ZodError) {
        const i = e.issues[0];
        return json({ error: `${i.path.join(".") || "Request"}: ${i.message}` }, { status: 400 });
      }
      console.error(req.method, req.nextUrl.pathname, e);
      return json({ error: "Something went wrong on the server. Try again." }, { status: 500 });
    }
  };
}

/** Route that needs a signed-in user. */
export const authed = (fn: (a: Args<User>) => Promise<Response>, limit = 600) =>
  wrap(async () => {
    const u = await currentUser();
    if (!u) throw new HttpError(401, "Sign in to continue");
    await rateLimit(`api:${u.id}`, limit, 60);
    return u;
  }, fn);

export const open = (fn: (a: Args<null>) => Promise<Response>) => wrap(async () => null, fn);

export async function body<T>(req: NextRequest, schema: ZodType<T>, maxBytes = 8 * 1024 * 1024): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request is too large");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Request is not valid JSON");
  }
  return schema.parse(data);
}
