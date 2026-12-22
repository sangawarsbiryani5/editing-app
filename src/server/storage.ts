import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand,
  GetObjectCommand, HeadObjectCommand, ListPartsCommand, PutObjectCommand, S3Client, UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "./config";

export type Part = { n: number; size: number };

export interface Storage {
  startUpload(key: string, mime: string): Promise<string>;
  /** A URL the browser can PUT one part to, or null when parts go through this server. */
  partUrl(key: string, uploadId: string, n: number): Promise<string | null>;
  writePart(key: string, uploadId: string, n: number, body: ReadableStream<Uint8Array>, max: number): Promise<void>;
  parts(key: string, uploadId: string): Promise<Part[]>;
  finishUpload(key: string, uploadId: string): Promise<number>;
  abortUpload(key: string, uploadId: string): Promise<void>;
  signedUrl(key: string, opts?: { downloadName?: string; mime?: string }): Promise<string>;
  download(key: string, file: string): Promise<void>;
  upload(key: string, file: string, mime: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const SIGNED_URL_TTL = 6 * 3600;

const disposition = (name: string) =>
  `attachment; filename="${name.replace(/[^\w .()-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/* ---------- Local disk ---------- */

const root = () => path.resolve(process.env.STORAGE_LOCAL_DIR || "./data/media");

export function localPath(key: string) {
  const p = path.resolve(root(), key);
  if (!p.startsWith(root() + path.sep)) throw new Error("bad storage key");
  return p;
}

const mac = (s: string) => createHmac("sha256", config.secret).update(s).digest("base64url");

export function verifyLocalUrl(key: string, params: URLSearchParams) {
  const exp = params.get("exp") ?? "", dl = params.get("dl") ?? "", mime = params.get("mime") ?? "";
  const want = Buffer.from(mac([key, exp, dl, mime].join("\n")));
  const got = Buffer.from(params.get("sig") ?? "");
  return want.length === got.length && timingSafeEqual(want, got) && Number(exp) * 1000 > Date.now();
}

class LocalStorage implements Storage {
  private dir(id: string) {
    return localPath(`.uploads/${id}`);
  }
  async startUpload(key: string) {
    const id = mac(key + Date.now()).slice(0, 24);
    await mkdir(this.dir(id), { recursive: true });
    return id;
  }
  async partUrl() {
    return null;
  }
  async writePart(_key: string, id: string, n: number, body: ReadableStream<Uint8Array>, max: number) {
    // Written under a temporary name, so a dropped connection never leaves a short part behind.
    const file = path.join(this.dir(id), String(n)), tmp = `${file}.${Math.random().toString(36).slice(2)}.tmp`;
    let size = 0;
    try {
      await pipeline(
        Readable.fromWeb(body as any),
        async function* (src: AsyncIterable<Buffer>) {
          for await (const chunk of src) {
            size += chunk.length;
            if (size > max) throw new Error("part too large");
            yield chunk;
          }
        },
        createWriteStream(tmp),
      );
      await rename(tmp, file);
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
  }
  async parts(_key: string, id: string) {
    const names = (await readdir(this.dir(id)).catch(() => [])).filter((f) => /^\d+$/.test(f));
    const list = await Promise.all(names.map(async (f) => ({ n: +f, size: (await stat(path.join(this.dir(id), f))).size })));
    return list.sort((a, b) => a.n - b.n);
  }
  async finishUpload(key: string, id: string) {
    const parts = await this.parts(key, id);
    const file = localPath(key);
    await mkdir(path.dirname(file), { recursive: true });
    const out = createWriteStream(file);
    for (const p of parts) await pipeline(createReadStream(path.join(this.dir(id), String(p.n))), out, { end: false });
    await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
    await rm(this.dir(id), { recursive: true, force: true });
    return (await stat(file)).size;
  }
  async abortUpload(_key: string, id: string) {
    await rm(this.dir(id), { recursive: true, force: true });
  }
  async signedUrl(key: string, o: { downloadName?: string; mime?: string } = {}) {
    // Rounded to the hour so the browser cache can reuse the same URL.
    const exp = String(Math.ceil(Date.now() / 3600_000) * 3600 + SIGNED_URL_TTL);
    const dl = o.downloadName ?? "", mime = o.mime ?? "";
    const qs = new URLSearchParams({ exp, sig: mac([key, exp, dl, mime].join("\n")) });
    if (dl) qs.set("dl", dl);
    if (mime) qs.set("mime", mime);
    return `/api/storage/${key}?${qs}`;
  }
  async download(key: string, file: string) {
    await copyFile(localPath(key), file);
  }
  async upload(key: string, file: string) {
    const p = localPath(key);
    await mkdir(path.dirname(p), { recursive: true });
    await copyFile(file, p);
  }
  async remove(key: string) {
    await rm(localPath(key), { force: true });
  }
}

export const contentDisposition = disposition;

/* ---------- S3 / R2 ---------- */

class S3Storage implements Storage {
  private bucket = process.env.S3_BUCKET!;
  private s3 = new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    // R2 and presigned browser uploads do not send the SDK's extra checksum headers.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  async startUpload(Key: string, ContentType: string) {
    const r = await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key, ContentType }));
    return r.UploadId!;
  }
  partUrl(Key: string, UploadId: string, PartNumber: number) {
    return getSignedUrl(this.s3, new UploadPartCommand({ Bucket: this.bucket, Key, UploadId, PartNumber }), { expiresIn: 3600 });
  }
  async writePart(): Promise<void> {
    throw new Error("parts go straight to the bucket");
  }
  private async list(Key: string, UploadId: string) {
    const out: { n: number; size: number; etag: string }[] = [];
    let marker: string | undefined;
    do {
      const r = await this.s3.send(new ListPartsCommand({ Bucket: this.bucket, Key, UploadId, PartNumberMarker: marker }));
      for (const p of r.Parts ?? []) out.push({ n: p.PartNumber!, size: p.Size!, etag: p.ETag! });
      marker = r.IsTruncated ? r.NextPartNumberMarker : undefined;
    } while (marker);
    return out;
  }
  async parts(key: string, id: string) {
    return (await this.list(key, id)).map(({ n, size }) => ({ n, size }));
  }
  async finishUpload(Key: string, UploadId: string) {
    const Parts = (await this.list(Key, UploadId)).map((p) => ({ PartNumber: p.n, ETag: p.etag }));
    await this.s3.send(new CompleteMultipartUploadCommand({ Bucket: this.bucket, Key, UploadId, MultipartUpload: { Parts } }));
    return (await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key }))).ContentLength!;
  }
  async abortUpload(Key: string, UploadId: string) {
    await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key, UploadId })).catch(() => {});
  }
  signedUrl(Key: string, o: { downloadName?: string; mime?: string } = {}) {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket, Key, ResponseContentType: o.mime,
        ResponseContentDisposition: o.downloadName ? disposition(o.downloadName) : undefined,
      }),
      { expiresIn: SIGNED_URL_TTL },
    );
  }
  async download(Key: string, file: string) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key }));
    await pipeline(r.Body as Readable, createWriteStream(file));
  }
  async upload(Key: string, file: string, ContentType: string) {
    const { size } = await stat(file);
    if (size < 64 * 1024 ** 2) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key, Body: createReadStream(file), ContentLength: size, ContentType }));
      return;
    }
    const UploadId = await this.startUpload(Key, ContentType), step = 32 * 1024 ** 2;
    try {
      for (let n = 1, at = 0; at < size; n++, at += step) {
        const end = Math.min(size, at + step);
        await this.s3.send(new UploadPartCommand({
          Bucket: this.bucket, Key, UploadId, PartNumber: n, ContentLength: end - at, Body: createReadStream(file, { start: at, end: end - 1 }),
        }));
      }
      await this.finishUpload(Key, UploadId);
    } catch (e) {
      await this.abortUpload(Key, UploadId);
      throw e;
    }
  }
  async remove(Key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
  }
}

let instance: Storage | undefined;
export const storage = () => (instance ??= process.env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage());
