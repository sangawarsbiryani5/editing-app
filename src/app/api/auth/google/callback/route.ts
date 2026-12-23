import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createUser, startSession } from "@/server/auth";
import { config } from "@/server/config";
import { one, q } from "@/server/db";
import { open } from "@/server/http";

export const GET = open(async ({ req }) => {
  const fail = (m: string) => NextResponse.redirect(`${config.appUrl}/login?error=${encodeURIComponent(m)}`);
  const jar = await cookies(), want = jar.get("oauth_state")?.value, p = req.nextUrl.searchParams;
  jar.delete({ name: "oauth_state", path: "/api/auth/google" });
  if (!config.google() || !want || p.get("state") !== want || !p.get("code")) return fail("Google sign-in was cancelled or expired. Try again.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code: p.get("code")!, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${config.appUrl}/api/auth/google/callback`, grant_type: "authorization_code",
    }),
  });
  if (!res.ok) return fail("Google did not confirm the sign-in. Try again.");
  // The ID token came straight from Google over TLS, so its signature needs no separate check.
  const claims = JSON.parse(Buffer.from((await res.json()).id_token.split(".")[1], "base64url").toString());
  if (!claims.email_verified) return fail("That Google account has no verified email.");
  const email = String(claims.email).toLowerCase();
  let id = (await one("select id from users where google_sub = $1", [claims.sub]))?.id as string | undefined;
  if (!id) {
    const existing = await one("select id, password_hash from users where email = $1", [email]);
    // Email sign-up does not verify the address, so someone else could have registered it first.
    // Linking by email alone would hand them this person's account.
    if (existing) return fail("That email already has an account. Sign in with your password.");
    id = await createUser({ email, name: claims.name ?? "", googleSub: claims.sub });
  }
  await startSession(id);
  await q("delete from rate_limits where resets_at < now() - interval '1 day'");
  return NextResponse.redirect(`${config.appUrl}/`);
});
