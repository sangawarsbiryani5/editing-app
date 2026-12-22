import { api, ApiError } from "./api";
import type { AssetInfo } from "./types";

const KEY = "uploads";
type Saved = Record<string, { id: string; at: number }>;
const load = (): Saved => {
  try {
    const all: Saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - v.at < 40 * 3600_000));
  } catch {
    return {};
  }
};
const store = (f: (s: Saved) => void) => {
  const s = load();
  f(s);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
};

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => (clearTimeout(t), rej(new DOMException("cancelled", "AbortError"))), { once: true });
});

/** XHR, because fetch cannot report how much has been sent. */
function put(url: string, body: Blob, onSent: (n: number) => void, signal?: AbortSignal) {
  return new Promise<void>((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.upload.onprogress = (e) => onSent(e.loaded);
    x.onload = () => (x.status < 300 ? res() : rej(new ApiError(x.status, "The upload was refused", null)));
    x.onerror = () => rej(new ApiError(0, "Connection lost", null));
    x.onabort = () => rej(new DOMException("cancelled", "AbortError"));
    signal?.addEventListener("abort", () => x.abort(), { once: true });
    x.send(body);
  });
}

/**
 * Sends a file in parts. Parts that fail are retried, and picking the same file again after a crash or
 * reload continues from the parts that already arrived.
 */
export async function uploadFile(file: File, o: { onProgress?: (p: number) => void; signal?: AbortSignal; isExport?: boolean } = {}): Promise<AssetInfo> {
  const print = `${file.name}|${file.size}|${file.lastModified}`;
  let id = o.isExport ? undefined : load()[print]?.id, partSize = 0;
  const have = new Set<number>();
  if (id) {
    try {
      const r = await api(`assets/${id}/parts`);
      partSize = r.partSize;
      for (const p of r.parts) have.add(p.n);
    } catch {
      id = undefined; // finished or removed since
    }
  }
  if (!id) {
    const r = await api("assets", { body: { name: file.name, size: file.size, export: o.isExport } });
    (id = r.id), (partSize = r.partSize);
    if (!o.isExport) store((s) => (s[print] = { id: id!, at: Date.now() }));
  }
  const total = Math.ceil(file.size / partSize), sent = new Map<number, number>(), size = (n: number) => Math.min(partSize, file.size - (n - 1) * partSize);
  for (const n of have) sent.set(n, size(n));
  const report = () => o.onProgress?.([...sent.values()].reduce((a, b) => a + b, 0) / file.size);
  const queue = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !have.has(n));
  report();
  const lane = async () => {
    for (let n = queue.shift(); n; n = queue.shift())
      for (let tries = 0; ; tries++) {
        try {
          const { url } = await api(`assets/${id}/parts/${n}`);
          await put(url, file.slice((n - 1) * partSize, n * partSize), (b) => (sent.set(n!, Math.min(b, size(n!))), report()), o.signal);
          sent.set(n, size(n));
          break;
        } catch (e: any) {
          sent.delete(n);
          if (e.name === "AbortError") throw e;
          const fatal = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 408;
          if (fatal || tries >= 6) throw e;
          await wait(Math.min(15000, 500 * 2 ** tries), o.signal);
        }
      }
  };
  try {
    await Promise.all([lane(), lane(), lane()]);
    return await api(`assets/${id}/complete`, { method: "POST" }).finally(() => store((s) => void delete s[print]));
  } catch (e: any) {
    if (e.name === "AbortError") {
      store((s) => void delete s[print]);
      api(`assets/${id}`, { method: "DELETE" }).catch(() => {});
    }
    throw e;
  }
}

export const ACCEPT = "video/*,image/jpeg,image/png,image/webp,image/gif,image/avif,image/svg+xml,audio/*,.mkv,.mov,.flac,.m4a,.cube";

export const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export function save(url: string, name: string) {
  const a = document.createElement("a");
  (a.href = url), (a.download = name);
  document.body.append(a);
  a.click();
  a.remove();
}
