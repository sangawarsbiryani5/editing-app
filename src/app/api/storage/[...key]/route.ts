import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { contentDisposition, localPath, verifyLocalUrl } from "@/server/storage";

/** Serves signed links for the local storage driver, with byte ranges so video can seek. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ key: string[] }> }) {
  const key = (await ctx.params).key.join("/"), p = req.nextUrl.searchParams;
  if (process.env.STORAGE_DRIVER === "s3" || !verifyLocalUrl(key, p)) return new Response("Link expired or not valid", { status: 403 });
  const file = localPath(key), info = await stat(file).catch(() => null);
  if (!info) return new Response("Not found", { status: 404 });
  const headers: Record<string, string> = {
    "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=21600", "Content-Type": p.get("mime") || "application/octet-stream",
    // Uploaded SVG and similar files must never run script on this origin.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  if (p.get("dl")) headers["Content-Disposition"] = contentDisposition(p.get("dl")!);
  let start = 0, end = info.size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = +m[1];
      if (m[2]) end = Math.min(end, +m[2]);
    } else start = Math.max(0, info.size - +m[2]);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
  }
  headers["Content-Length"] = String(end - start + 1);
  const s = createReadStream(file, { start, end });
  req.signal.addEventListener("abort", () => s.destroy());
  return new Response(Readable.toWeb(s) as ReadableStream, { status, headers });
}
