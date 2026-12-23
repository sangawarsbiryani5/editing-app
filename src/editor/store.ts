"use client";
import { current, isDraft, produce, setAutoFreeze } from "immer";
import { create } from "zustand";
import { api, ApiError } from "@/lib/api";
import { useLibrary } from "@/lib/library";
import { toast } from "@/lib/toast";
import { closeGaps, findClip, isPhoto, mainTrack, newId, placeOnTrack, removeClips, structuredCloneSafe, trackKindFor, addTrack } from "@/engine/ops";
import { Player } from "@/engine/player";
import { docSchema, type Clip, type Doc, type Key } from "@/engine/schema";
import { clipEnd, resolve } from "@/engine/timing";
import { readDraft, writeDraft, dropDraft } from "./draft";

setAutoFreeze(true);

export type Tool = "select" | "brush" | "erase" | "heal" | "redeye" | "whiten" | "crop" | "eyedropper";
export type SaveState = "saved" | "dirty" | "saving" | "offline" | "conflict";
export type Panel = "media" | "audio" | "text" | "elements" | "filters" | "transitions" | "templates" | "draw" | "retouch" | "layers" | "canvas";

type State = {
  id: string; name: string; revision: number; doc: Doc; ready: boolean;
  sel: string[]; time: number; playing: boolean;
  past: Doc[]; future: Doc[];
  save: SaveState;
  /** Unsaved work found on this device that is based on an older server copy. */
  recover: Doc | null;
  tool: Tool; brush: { size: number; color: string; soft: number };
  panel: Panel | null; inspector: boolean;
  snap: boolean; magnetic: boolean; pps: number;
  editingText: string | null;
  crop: { id: string; l: number; t: number; r: number; b: number; ratio: number | null } | null;
  exporting: boolean;
  onPick: ((color: string) => void) | null;
};

export const player = { current: null as Player | null };
export function ensurePlayer() {
  return (player.current ??= Object.assign(new Player(), {
    onTime: (time: number) => set({ time }), onState: (playing: boolean) => set({ playing }), onError: (m: string) => toast(m, "error"),
  }));
}
const HISTORY = 200;

export const useEditor = create<State>(() => ({
  id: "", name: "", revision: 0, doc: null as unknown as Doc, ready: false, sel: [], time: 0, playing: false, past: [], future: [], save: "saved", recover: null,
  tool: "select", brush: { size: 24, color: "#ffb224", soft: 0 }, panel: "media", inspector: true, snap: true, magnetic: false, pps: 60, editingText: null, crop: null, exporting: false, onPick: null,
}));
const get = useEditor.getState, set = useEditor.setState;

/* ---- Loading and saving ---- */

/** Text that is equal for equal documents. The database does not keep key order. */
const canonical = (d: Doc) => JSON.stringify(d, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

export function answerRecovery(yes: boolean) {
  const { recover, id } = get();
  set({ recover: null });
  if (yes && recover) edit((d) => void Object.assign(d, recover));
  else void dropDraft(id);
}

export async function openProject(id: string) {
  set({ ready: false });
  const p = await api(`projects/${id}`);
  let doc = docSchema.parse(p.doc);
  // A leftover draft means the tab closed or crashed before its last change was saved.
  const draft = await readDraft(id), kept = draft && docSchema.safeParse(draft.doc);
  let recovered = false, recover: Doc | null = null;
  if (kept?.success && canonical(kept.data) !== canonical(doc)) {
    if (draft!.revision === p.revision) (doc = kept.data), (recovered = true);
    else recover = kept.data; // The server copy moved on since, so the person chooses.
  } else if (draft) void dropDraft(id);
  const photo = doc.kind === "photo";
  set({
    id, name: p.name, revision: p.revision, doc, ready: true, sel: [], time: 0, playing: false, past: [], future: [], save: recovered ? "dirty" : "saved", recover,
    tool: "select", crop: null, editingText: null, exporting: false, panel: typeof innerWidth !== "undefined" && innerWidth < 900 ? null : photo && doc.tracks.length ? "layers" : "media",
    inspector: typeof innerWidth === "undefined" || innerWidth >= 900,
  });
  if (recovered) toast("Recovered changes from your last session", "ok"), schedule();
}

let timer: ReturnType<typeof setTimeout> | undefined, saving: Promise<void> | null = null, lastThumb = 0;

function changed() {
  const s = get();
  if (s.save !== "conflict") set({ save: "dirty" });
  void writeDraft(s.id, s.revision, s.doc);
  schedule();
}
function schedule(ms = 1200) {
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow(), ms);
}

export async function saveNow(force = false): Promise<void> {
  clearTimeout(timer);
  if (saving) await saving;
  const s = get();
  if (!s.id || (!force && (s.save === "saved" || s.save === "conflict"))) return;
  const { id, doc, revision } = s;
  set({ save: "saving" });
  saving = (async () => {
    try {
      const r = await api(`projects/${id}`, { method: "PUT", body: { doc, revision } });
      if (get().id !== id) return;
      const same = get().doc === doc;
      set({ revision: r.revision, save: same ? "saved" : "dirty" });
      if (same) await dropDraft(id);
      else void writeDraft(id, r.revision, get().doc), schedule();
      if (Date.now() - lastThumb > 15000) void saveThumbnail();
    } catch (e) {
      if (get().id !== id) return;
      if (e instanceof ApiError && e.status === 409) set({ save: "conflict" });
      else {
        set({ save: "offline" });
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) toast(`Could not save: ${e.message}`, "error");
        schedule(8000);
      }
    }
  })();
  await saving;
  saving = null;
}

/** Keeps this tab's version when another tab or device saved in between. */
export async function keepMine() {
  const p = await api(`projects/${get().id}`);
  set({ revision: p.revision, save: "dirty" });
  await saveNow();
}
export async function takeTheirs() {
  await dropDraft(get().id);
  await openProject(get().id);
}

export async function saveThumbnail() {
  lastThumb = Date.now();
  const { id } = get(), blob = await player.current?.snapshot();
  if (blob) await fetch(`/api/projects/${id}/thumbnail`, { method: "PUT", body: blob }).catch(() => {});
}

export async function rename(name: string) {
  name = name.trim().slice(0, 120);
  if (!name || name === get().name) return;
  set({ name });
  await api(`projects/${get().id}`, { method: "PATCH", body: { name } }).catch((e) => toast(e.message, "error"));
}

/* ---- Editing ---- */

let lastKey = "", lastAt = 0;

/** Every change to the document goes through here. Changes with the same key in quick succession become one undo step. A "!" in the key joins them until settle(). */
export function edit(fn: (d: Doc) => void, key = "") {
  const s = get(), before = s.doc;
  const doc = produce(before, (d) => {
    fn(d as Doc);
    if (get().magnetic && !isPhoto(d as Doc)) {
      const m = mainTrack(d as Doc);
      if (m && !m.locked) closeGaps(m);
    }
  });
  if (doc === before) return;
  const now = performance.now(), merge = !!key && key === lastKey && (key.includes("!") || now - lastAt < 900) && s.past.length > 0;
  (lastKey = key), (lastAt = now);
  set({ doc, past: merge ? s.past : [...s.past.slice(-HISTORY + 1), before], future: [], sel: s.sel.filter((id) => findClip(doc, id)) });
  changed();
}
/** Ends the current undo step, for example when a slider is released. */
export const settle = () => void (lastKey = "");

export function undo() {
  const { past, future, doc, sel } = get(), prev = past.at(-1);
  if (!prev) return;
  settle();
  set({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], sel: sel.filter((id) => findClip(prev, id)), crop: null, editingText: null });
  changed();
}
export function redo() {
  const { past, future, doc, sel } = get(), next = future[0];
  if (!next) return;
  settle();
  set({ doc: next, past: [...past, doc], future: future.slice(1), sel: sel.filter((id) => findClip(next, id)), crop: null, editingText: null });
  changed();
}

export const select = (ids: string[] | string | null, add = false) => {
  const list = ids === null ? [] : Array.isArray(ids) ? ids : [ids];
  set((s) => ({ sel: add ? (list.every((i) => s.sel.includes(i)) ? s.sel.filter((i) => !list.includes(i)) : [...s.sel, ...list]) : list }));
};

export const editClip = (id: string, fn: (c: Clip, d: Doc) => void, key = "") => edit((d) => { const f = findClip(d, id); if (f && !f.tr.locked) fn(f.c, d); }, key && `${id}:${key}`);
/** Applies a change to every selected clip. */
export const editSel = (fn: (c: Clip, d: Doc) => void, key = "") => { const { sel } = get(); edit((d) => sel.forEach((id) => { const f = findClip(d, id); if (f && !f.tr.locked) fn(f.c, d); }), key && `${sel.join()}:${key}`); };

export function useSelected(): Clip | null {
  return useEditor((s) => (s.sel.length ? findClip(s.doc, s.sel[s.sel.length - 1])?.c ?? null : null));
}

/** The selected clip as it looks at the playhead. */
export function useLive(c: Clip): Clip {
  const t = useEditor((s) => (c.keys ? s.time : 0));
  return c.keys ? resolve(c, Math.min(c.duration, Math.max(0, t - c.start))) : c;
}

/* ---- Keyframes ---- */

const at = (c: Clip) => Math.round(Math.min(c.duration, Math.max(0, get().time - c.start)) * 1000) / 1000;
const near = (ks: Key[] | undefined, t: number) => ks?.find((k) => Math.abs(k.t - t) < 0.5 / get().doc.fps + 1e-3);
const plain = (c: Clip, prop: string): number =>
  prop === "scale" ? 1 : prop.startsWith("adjust.") ? (c.adjust as any)?.[prop.slice(7)] ?? 0 : (c as any)[prop] ?? (prop === "rotation" ? 0 : 1);

/** Sets a property. When it is animated, this writes a keyframe at the playhead instead. */
export function setProp(c: Clip, prop: string, v: number) {
  const ks = c.keys?.[prop];
  if (ks?.length) {
    const t = at(c), k = near(ks, t);
    if (k) k.v = v;
    else ks.push({ t, v, ease: "in-out" }), ks.sort((a, b) => a.t - b.t);
  } else if (prop.startsWith("adjust.")) {
    const name = prop.slice(7);
    c.adjust = { ...c.adjust, [name]: v };
    if (!v) delete c.adjust[name];
  } else if (prop === "scale") {
    c.w = Math.max(1, c.w * v);
    c.h = Math.max(1, c.h * v);
  } else (c as any)[prop] = v;
}

export function toggleKey(id: string, prop: string) {
  editClip(id, (c) => {
    const t = at(c), ks = (c.keys ??= {})[prop] ?? [], hit = near(ks, t);
    const live = resolve(isDraft(c) ? current(c) : c, t);
    if (hit) {
      const rest = ks.filter((k) => k !== hit);
      if (rest.length) c.keys[prop] = rest;
      else {
        delete c.keys[prop];
        if (!Object.keys(c.keys).length) delete c.keys;
        setProp(c, prop, hit.v);
      }
    } else c.keys[prop] = [...ks, { t, v: prop === "scale" ? live.w / c.w : plain(live, prop), ease: "in-out" as const }].sort((a, b) => a.t - b.t);
  });
}
export const keyState = (c: Clip, prop: string, time: number): "none" | "some" | "here" => {
  const ks = c.keys?.[prop];
  return !ks?.length ? "none" : near(ks, time - c.start) ? "here" : "some";
};

/* ---- Clipboard ---- */

let clipboard: { clip: Clip; kind: ReturnType<typeof trackKindFor> }[] = [];
export function copy() {
  const { doc, sel } = get();
  clipboard = sel.map((id) => findClip(doc, id)?.c).filter((c): c is Clip => !!c).map((c) => ({ clip: structuredCloneSafe(c), kind: trackKindFor(c) }));
  return clipboard.length > 0;
}
export function cut() {
  if (copy()) edit((d) => removeClips(d, get().sel));
}
export function paste() {
  if (!clipboard.length) return;
  const first = Math.min(...clipboard.map((c) => c.clip.start)), t = get().time, ids: string[] = [];
  edit((d) => {
    for (const { clip, kind } of clipboard) {
      const c = { ...structuredCloneSafe(clip), id: newId() };
      ids.push(c.id);
      if (isPhoto(d)) {
        (c.x += d.width * 0.03), (c.y += d.height * 0.03);
        d.tracks.push({ id: newId(), kind, name: c.name.slice(0, 80), clips: [c] });
        continue;
      }
      const start = t + clip.start - first, tr = d.tracks.find((x) => x.kind === kind && !x.locked && x.clips.every((o) => clipEnd(o) <= start || o.start >= start + c.duration)) ?? addTrack(d, kind);
      placeOnTrack(tr, c, start);
    }
  });
  select(ids);
}

export const seek = (t: number) => player.current?.seek(t);
export const libraryAssets = () => useLibrary.getState().assets;
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") (window as any).__editor = { useEditor, player, edit };
