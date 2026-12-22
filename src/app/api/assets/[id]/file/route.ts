import { NextResponse } from "next/server";
import { getAsset } from "@/server/assets";
import { config } from "@/server/config";
import { authed, HttpError } from "@/server/http";
import { storage } from "@/server/storage";

const MIME: Record<string, string> = { mp4: "video/mp4", m4a: "audio/mp4", jpg: "image/jpeg", webp: "image/webp", png: "image/png", json: "application/json" };

/** Stable address for a private file. Checks ownership, then redirects to a short-lived signed URL. */
export const GET = authed(async ({ req, params, user }) => {
  const a = await getAsset(params.id, user.id), p = req.nextUrl.searchParams, v = p.get("v");
  if (v && !a.variants[v]) throw new HttpError(404, "That version of the file is not ready");
  const url = await storage().signedUrl(v ? a.variants[v] : a.storage_key, { mime: v ? MIME[a.variants[v].split(".").pop()!] : a.mime, downloadName: p.has("download") ? a.name : undefined });
  const res = NextResponse.redirect(new URL(url, req.nextUrl.origin), 302);
  // Behind a proxy the origin above can be an internal host, so same-app links stay relative.
  if (url.startsWith("/")) res.headers.set("Location", url);
  else if (!url.startsWith("https:") && config.appUrl.startsWith("https:")) throw new Error("S3_ENDPOINT must use https");
  res.headers.set("Cache-Control", "private, max-age=1800");
  return res;
}, 3000);
