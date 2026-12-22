"use client";
import { create } from "zustand";
import { api } from "./api";
import { toast } from "./toast";
import type { AssetInfo } from "./types";
import { uploadFile } from "./upload";

type Up = { key: string; name: string; progress: number; error?: string; abort: AbortController; file: File };
type Library = {
  assets: Map<string, AssetInfo>;
  uploads: Up[];
  loaded: boolean;
  refresh(): Promise<void>;
  /** Uploads files and resolves with each finished asset, once it is ready to edit. */
  add(files: Iterable<File>): Promise<AssetInfo[]>;
  retry(key: string): void;
  dismiss(key: string): void;
  put(a: AssetInfo): void;
  remove(id: string): Promise<void>;
  whenReady(id: string): Promise<AssetInfo>;
};

let polling = false;
const waiters = new Map<string, ((a: AssetInfo) => void)[]>();

export const useLibrary = create<Library>((set, get) => {
  const patch = (key: string, p: Partial<Up>) => set((s) => ({ uploads: s.uploads.map((u) => (u.key === key ? { ...u, ...p } : u)) }));

  /** While something is being prepared, asks the server now and then until it is done. */
  async function poll() {
    if (polling) return;
    polling = true;
    let wait = 600;
    while ([...get().assets.values()].some((a) => a.status === "processing")) {
      await new Promise((r) => setTimeout(r, wait));
      wait = Math.min(4000, wait * 1.25);
      await get().refresh().catch(() => {});
    }
    polling = false;
  }

  async function send(up: Up) {
    try {
      const a = await uploadFile(up.file, { signal: up.abort.signal, onProgress: (progress) => patch(up.key, { progress }) });
      set((s) => ({ uploads: s.uploads.filter((u) => u.key !== up.key) }));
      get().put(a);
      return a;
    } catch (e: any) {
      if (e.name === "AbortError") set((s) => ({ uploads: s.uploads.filter((u) => u.key !== up.key) }));
      else patch(up.key, { error: e.message });
      return null;
    }
  }

  return {
    assets: new Map(),
    uploads: [],
    loaded: false,
    async refresh() {
      const { assets } = await api<{ assets: AssetInfo[] }>("assets");
      const old = get().assets, next = new Map(assets.map((a) => {
        // Unchanged rows keep their identity, so the editor does not redraw for nothing.
        const o = old.get(a.id);
        return [a.id, o && o.status === a.status && o.name === a.name ? o : a] as const;
      }));
      const same = next.size === old.size && [...next].every(([k, v]) => old.get(k) === v);
      if (!same || !get().loaded) set({ assets: next, loaded: true });
      for (const a of assets) if (a.status !== "processing") waiters.get(a.id)?.forEach((f) => f(a)), waiters.delete(a.id);
      if (assets.some((a) => a.status === "processing")) poll();
    },
    async add(files) {
      const ups: Up[] = [...files].map((file) => ({ key: Math.random().toString(36), name: file.name, progress: 0, abort: new AbortController(), file }));
      set((s) => ({ uploads: [...ups, ...s.uploads] }));
      const done = await Promise.all(ups.map(send));
      return Promise.all(done.filter((a): a is AssetInfo => !!a).map((a) => get().whenReady(a.id)));
    },
    retry(key) {
      const u = get().uploads.find((x) => x.key === key);
      if (u) patch(key, { error: undefined }), void send(u);
    },
    dismiss(key) {
      const u = get().uploads.find((x) => x.key === key);
      if (u?.error) set((s) => ({ uploads: s.uploads.filter((x) => x.key !== key) }));
      else u?.abort.abort();
    },
    put(a) {
      set((s) => ({ assets: new Map([[a.id, a], ...[...s.assets].filter(([k]) => k !== a.id)]) }));
      if (a.status === "processing") poll();
    },
    async remove(id) {
      await api(`assets/${id}`, { method: "DELETE" });
      set((s) => ({ assets: new Map([...s.assets].filter(([k]) => k !== id)) }));
    },
    whenReady(id) {
      const a = get().assets.get(id);
      if (a && a.status !== "processing") return Promise.resolve(a);
      return new Promise<AssetInfo>((r) => waiters.set(id, [...(waiters.get(id) ?? []), r])).then((r) => (r.status === "failed" && toast(`${r.name}: ${r.error}`, "error"), r));
    },
  };
});
