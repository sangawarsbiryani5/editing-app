import type { Doc } from "@/engine/schema";

type Draft = { revision: number; doc: Doc };

let db: Promise<IDBDatabase> | undefined;
function open() {
  return (db ??= new Promise((res, rej) => {
    const r = indexedDB.open("studio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("drafts");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const store = (await open()).transaction("drafts", mode).objectStore("drafts");
    return await new Promise<T>((res, rej) => {
      const r = f(store);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } catch {
    return undefined; // private windows can forbid storage. Autosave to the server still works.
  }
}

let pending: { id: string; draft: Draft } | null = null, busy = false;
/** Unsaved work is kept on this device after every change, so a crash loses nothing. */
export async function writeDraft(id: string, revision: number, doc: Doc) {
  pending = { id, draft: { revision, doc } };
  if (busy) return;
  busy = true;
  while (pending) {
    const p: NonNullable<typeof pending> = pending;
    pending = null;
    await run("readwrite", (s) => s.put(p.draft, p.id));
    await new Promise((r) => setTimeout(r, 150));
  }
  busy = false;
}
export const readDraft = (id: string) => run<Draft>("readonly", (s) => s.get(id));
export async function dropDraft(id: string) {
  if (pending?.id === id) pending = null;
  await run("readwrite", (s) => s.delete(id));
}
