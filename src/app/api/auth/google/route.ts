import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { token } from "@/server/auth";
import { config } from "@/server/config";
import { HttpError, open } from "@/server/http";

export const GET = open(async () => {
  if (!config.google()) throw new HttpError(404, "Google sign-in is not configured");
  const state = token();
  (await cookies()).set("oauth_state", state, { httpOnly: true, sameSite: "lax", secure: config.appUrl.startsWith("https:"), path: "/api/auth/google", maxAge: 600 });
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: `${config.appUrl}/api/auth/google/callback`,
    response_type: "code", scope: "openid email profile", state,
  }).toString();
  return NextResponse.redirect(u);
});
