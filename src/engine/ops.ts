import { nanoid } from "nanoid";
import type { AssetInfo } from "@/lib/types";
import type { Clip, Doc, Key, Track } from "./schema";
import { textHeight } from "./text";
import { clipEnd, EPS, keyValue, snapToFrame, sourceTime, speedOf } from "./timing";

/** Edits to a document. All of them change the draft they are given, so they run inside one undo step. */

export const newId = () => nanoid(10);
export const isPhoto = (d: Doc) => d.kind === "photo";

export function emptyDoc(kind: Doc["kind"], width: number, height: number, fps = 30): Doc {
  return {
    v: 1, kind, width, height, fps, background: { type: "solid", color: kind === "video" ? "#000000" : "#ffffff" },
    tracks: kind === "photo" ? [] : [{ id: newId(), kind: "visual", name: "Video 1", clips: [] }],
  };
}

export function findClip(d: Doc, id: string): { tr: Track; c: Clip } | null {
  for (const tr of d.tracks) for (const c of tr.clips) if (c.id === id) return { tr, c };
  return null;
}

export const trackKindFor = (c: Pick<Clip, "type">): Track["kind"] => (c.type === "audio" ? "audio" : c.type === "text" ? "text" : "visual");
const TRACK_LABEL = { visual: "Video", text: "Text", audio: "Audio" };

export function addTrack(d: Doc, kind: Track["kind"], above?: string): Track {
  const n = d.tracks.filter((t) => t.kind === kind).length + 1, tr: Track = { id: newId(), kind, name: `${TRACK_LABEL[kind]} ${n}`, clips: [] };
  // Sound tracks sit under the picture. New picture tracks go on top.
  if (kind === "audio") d.tracks.unshift(tr);
  else if (above) d.tracks.splice(d.tracks.findIndex((t) => t.id === above) + 1, 0, tr);
  else d.tracks.push(tr);
  return d.tracks.find((t) => t.id === tr.id)!;
}

const sort = (tr: Track) => tr.clips.sort((a, b) => a.start - b.start);
const isFree = (tr: Track, start: number, end: number, ignore?: string) => tr.clips.every((c) => c.id === ignore || clipEnd(c) <= start + EPS || c.start >= end - EPS);

/** Puts a clip on a track. When it lands on another clip it goes before or after it, and later clips move along. */
export function placeOnTrack(tr: Track, c: Clip, at: number) {
  c.start = Math.max(0, at);
  const others = tr.clips.filter((o) => o.id !== c.id);
  const under = others.find((o) => o.start < c.start - EPS && clipEnd(o) > c.start + EPS);
  if (under) c.start = c.start < under.start + under.duration / 2 ? under.start : clipEnd(under);
  const later = others.filter((o) => o.start >= c.start - EPS).sort((a, b) => a.start - b.start);
  const push = later.length ? clipEnd(c) - later[0].start : 0;
  if (push > EPS) for (const o of later) o.start += push;
  if (!tr.clips.some((o) => o.id === c.id)) tr.clips.push(c);
  sort(tr);
}

export function addClip(d: Doc, c: Clip, trackId?: string) {
  const kind = trackKindFor(c);
  if (isPhoto(d)) {
    d.tracks.push({ id: newId(), kind, name: c.name.slice(0, 80), clips: [c] });
    return;
  }
  const want = trackId && d.tracks.find((t) => t.id === trackId && t.kind === kind && !t.locked);
  if (want) return placeOnTrack(want, c, c.start);
  const same = d.tracks.filter((t) => t.kind === kind && !t.locked);
  const open = same.find((t) => isFree(t, c.start, clipEnd(c)) && (kind !== "visual" || !t.clips.length || t !== same[0] || c.type === "video"));
  placeOnTrack(open ?? addTrack(d, kind), c, c.start);
}

/** Pulls the clips of the main track together. */
export function closeGaps(tr: Track) {
  let at = 0;
  for (const c of sort(tr)) (c.start = at), (at += c.duration);
}
export const mainTrack = (d: Doc) => d.tracks.find((t) => t.kind === "visual");

export function removeClips(d: Doc, ids: string[], ripple = false) {
  for (const tr of d.tracks) {
    if (tr.locked) continue;
    for (const c of tr.clips.filter((c) => ids.includes(c.id))) {
      tr.clips.splice(tr.clips.indexOf(c), 1);
      if (ripple) for (const o of tr.clips) if (o.start >= clipEnd(c) - EPS) o.start -= c.duration;
    }
  }
  if (isPhoto(d)) d.tracks = d.tracks.filter((t) => t.clips.length);
}

function cutKeys(keys: Clip["keys"], at: number): [Clip["keys"], Clip["keys"]] {
  if (!keys) return [undefined, undefined];
  const left: Record<string, Key[]> = {}, right: Record<string, Key[]> = {};
  for (const [p, ks] of Object.entries(keys)) {
    if (!ks.length) continue;
    const v = keyValue(ks, at), before = ks.filter((k) => k.t < at - EPS), after = ks.filter((k) => k.t > at + EPS);
    left[p] = [...before, { t: at, v, ease: "linear" }];
    right[p] = [{ t: 0, v, ease: before.at(-1)?.ease === "hold" ? "hold" : "linear" }, ...after.map((k) => ({ ...k, t: k.t - at }))];
  }
  return [left, right];
}

/** Cuts a clip at t and returns the new right-hand part. */
export function splitClip(d: Doc, id: string, t: number): Clip | null {
  const f = findClip(d, id);
  if (!f || f.tr.locked) return null;
  const { tr, c } = f, min = 1 / d.fps;
  t = snapToFrame(t, d.fps);
  if (t < c.start + min - EPS || t > clipEnd(c) - min + EPS) return null;
  const local = t - c.start, [lk, rk] = cutKeys(c.keys, local);
  const right: Clip = { ...c, id: newId(), start: t, duration: clipEnd(c) - t, in: c.freeze ? c.in : sourceTime(c, t) };
  delete right.transIn;
  delete right.fadeIn;
  if (rk) right.keys = rk;
  if (right.anim) right.anim = { ...right.anim, in: "none" };
  if (lk) c.keys = lk;
  delete c.transOut;
  delete c.fadeOut;
  if (c.anim) c.anim = { ...c.anim, out: "none" };
  c.duration = local;
  tr.clips.push(right);
  sort(tr);
  return right;
}

/** The longest a clip can be before its file runs out. */
const room = (c: Clip, a?: AssetInfo) => (a?.duration && !c.freeze && (c.type === "video" || c.type === "audio") ? { len: a.duration, sp: speedOf(c) } : null);

export function trimClip(d: Doc, id: string, edge: "start" | "end", t: number, asset?: AssetInfo) {
  const f = findClip(d, id);
  if (!f || f.tr.locked) return;
  const { tr, c } = f, min = 1 / d.fps, src = room(c, asset);
  t = snapToFrame(t, d.fps);
  if (edge === "end") {
    const next = tr.clips.filter((o) => o.start >= clipEnd(c) - EPS && o !== c).reduce((m, o) => Math.min(m, o.start), Infinity);
    let end = Math.min(Math.max(t, c.start + min), next);
    if (src) end = Math.min(end, c.start + (src.len - (c.in ?? 0)) / src.sp);
    c.duration = Math.max(min, end - c.start);
  } else {
    const prev = tr.clips.filter((o) => clipEnd(o) <= c.start + EPS && o !== c).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
    let start = Math.max(Math.min(t, clipEnd(c) - min), prev, 0);
    if (src) start = Math.max(start, c.start - (c.in ?? 0) / src.sp);
    const by = start - c.start;
    if (src) c.in = Math.max(0, (c.in ?? 0) + by * src.sp);
    if (c.keys) for (const ks of Object.values(c.keys)) for (const k of ks) k.t = Math.max(0, k.t - by);
    c.start = start;
    c.duration -= by;
  }
  if (c.transIn) c.transIn.duration = Math.min(c.transIn.duration, c.duration);
}

export function setSpeed(d: Doc, id: string, speed: number) {
  const f = findClip(d, id);
  if (!f) return;
  const { tr, c } = f, old = c.speed ?? 1, k = old / speed, was = clipEnd(c);
  c.speed = speed;
  c.duration = Math.max(1 / d.fps, c.duration * k);
  if (c.keys) for (const ks of Object.values(c.keys)) for (const key of ks) key.t *= k;
  // Following clips keep their distance.
  const by = clipEnd(c) - was;
  for (const o of tr.clips) if (o !== c && o.start >= was - EPS) o.start += by;
}

export function duplicateClips(d: Doc, ids: string[]): string[] {
  const out: string[] = [];
  for (const tr of [...d.tracks])
    for (const c of tr.clips.filter((c) => ids.includes(c.id))) {
      const copy: Clip = { ...structuredCloneSafe(c), id: newId() };
      out.push(copy.id);
      if (isPhoto(d)) {
        (copy.x += d.width * 0.03), (copy.y += d.height * 0.03);
        d.tracks.splice(d.tracks.indexOf(tr) + 1, 0, { ...tr, id: newId(), clips: [copy] });
      } else placeOnTrack(tr, copy, clipEnd(c));
    }
  return out;
}
/** Works on immer drafts, which structuredClone rejects. */
export const structuredCloneSafe = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Moves clips by the same amount of time. Used for groups, which only move into free space. */
export function moveGroup(d: Doc, ids: string[], by: number) {
  const list = d.tracks.flatMap((tr) => tr.clips.filter((c) => ids.includes(c.id)).map((c) => ({ tr, c })));
  if (!list.length || list.some(({ tr }) => tr.locked)) return;
  by = Math.max(by, -Math.min(...list.map(({ c }) => c.start)));
  const fits = list.every(({ tr, c }) => tr.clips.every((o) => ids.includes(o.id) || clipEnd(o) <= c.start + by + EPS || o.start >= clipEnd(c) + by - EPS));
  if (fits) for (const { c } of list) c.start += by;
}

export function moveClip(d: Doc, id: string, start: number, trackId?: string | "new") {
  const f = findClip(d, id);
  if (!f || f.tr.locked) return;
  const { tr, c } = f, kind = trackKindFor(c);
  let to = trackId === "new" ? addTrack(d, kind) : trackId ? d.tracks.find((t) => t.id === trackId)! : tr;
  if (!to || to.kind !== kind || to.locked) to = tr;
  if (to !== tr) tr.clips.splice(tr.clips.indexOf(c), 1);
  placeOnTrack(to, to === tr ? c : { ...c }, snapToFrame(start, d.fps));
}

/** Joins pieces that were cut from the same file and still follow on from each other. */
export function mergeClips(d: Doc, ids: string[]): string | null {
  for (const tr of d.tracks) {
    const cs = tr.clips.filter((c) => ids.includes(c.id)).sort((a, b) => a.start - b.start);
    if (cs.length < 2 || cs.length !== ids.length) continue;
    for (let i = 1; i < cs.length; i++) {
      const a = cs[i - 1], b = cs[i], same = a.type === b.type && a.assetId === b.assetId && (a.speed ?? 1) === (b.speed ?? 1) && !!a.freeze === !!b.freeze;
      const timed = a.type === "video" || a.type === "audio";
      if (!same || Math.abs(clipEnd(a) - b.start) > 0.01 || (timed && !a.freeze && Math.abs(sourceTime(a, b.start) - (b.in ?? 0)) > 0.02)) return null;
      if (!timed && JSON.stringify([a.text, a.shape, a.sticker]) !== JSON.stringify([b.text, b.shape, b.sticker])) return null;
    }
    const first = cs[0], last = cs.at(-1)!;
    first.duration = clipEnd(last) - first.start;
    if (last.fadeOut) first.fadeOut = last.fadeOut;
    if (last.transOut) first.transOut = last.transOut;
    tr.clips = tr.clips.filter((c) => c === first || !ids.includes(c.id));
    return first.id;
  }
  return null;
}

/** Holds the frame at t for two seconds and moves the rest of the clip later. */
export function freezeAt(d: Doc, id: string, t: number, hold = 2): string | null {
  const f = findClip(d, id);
  if (!f || f.c.type !== "video" || f.tr.locked) return null;
  const at = sourceTime(f.c, t), right = splitClip(d, id, t), { tr, c } = f;
  const where = right ? right.start : t < c.start + c.duration / 2 ? c.start : clipEnd(c);
  for (const o of tr.clips) if (o.start >= where - EPS) o.start += hold;
  const frozen: Clip = { ...structuredCloneSafe(c), id: newId(), name: `${c.name} (still)`.slice(0, 255), start: where, duration: hold, in: at, freeze: true, speed: 1 };
  for (const k of ["keys", "transIn", "transOut", "fadeIn", "fadeOut"] as const) delete frozen[k];
  tr.clips.push(frozen);
  sort(tr);
  return frozen.id;
}

export function detachAudio(d: Doc, id: string): string | null {
  const f = findClip(d, id);
  if (!f || f.c.type !== "video" || f.c.muted || f.c.freeze) return null;
  const { c } = f, a: Clip = {
    id: newId(), type: "audio", name: c.name, assetId: c.assetId, start: c.start, duration: c.duration, in: c.in, speed: c.speed, x: 0, y: 0, w: 1, h: 1,
    volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, eq: c.eq, ...(c.keys?.volume ? { keys: { volume: structuredCloneSafe(c.keys.volume) } } : {}),
  };
  for (const k of Object.keys(a) as (keyof Clip)[]) if (a[k] === undefined) delete a[k];
  c.muted = true;
  addClip(d, a);
  return a.id;
}

/* ---- New clips ---- */

export function assetClip(d: Doc, a: AssetInfo, start: number): Clip {
  const base = { id: newId(), name: a.name, assetId: a.id, start, x: d.width / 2, y: d.height / 2 };
  if (a.kind === "audio") return { ...base, type: "audio", duration: Math.max(0.05, a.duration ?? 5), in: 0, w: 1, h: 1, x: 0, y: 0 };
  const w = a.width ?? 100, h = a.height ?? 100, k = Math.min(d.width / w, d.height / h);
  return { ...base, type: a.kind === "video" ? "video" : "image", duration: a.kind === "video" ? Math.max(0.05, a.duration ?? 5) : 5, ...(a.kind === "video" ? { in: 0 } : {}), w: w * k, h: h * k };
}

type Preset = Partial<NonNullable<Clip["text"]>>;
export function textClip(d: Doc, start: number, style: Preset = {}, extra: Partial<Clip> = {}): Clip {
  const m = Math.min(d.width, d.height), w = d.width * 0.84;
  const text = { text: "Your text", font: "Poppins", size: Math.round(m * 0.09), weight: 800, color: "#ffffff", align: "center" as const, lineHeight: 1.15, spacing: 0, ...style };
  const box = extra.w ?? w;
  return { id: newId(), type: "text", name: "Text", start, duration: 4, x: d.width / 2, y: d.height / 2, w: box, h: textHeight(text, box), text, ...extra };
}

export function shapeClip(d: Doc, start: number, kind: NonNullable<Clip["shape"]>["kind"], color = "#ffb224"): Clip {
  const m = Math.min(d.width, d.height) * 0.4;
  return {
    id: newId(), type: "shape", name: kind[0].toUpperCase() + kind.slice(1), start, duration: 4, x: d.width / 2, y: d.height / 2,
    w: kind === "line" ? m * 1.5 : m, h: kind === "line" ? Math.max(4, m * 0.02) : kind === "arrow" ? m * 0.6 : m, shape: { kind, fill: { type: "solid", color } },
  };
}

export function stickerClip(d: Doc, start: number, icon: string, color = "#ffb224"): Clip {
  const m = Math.min(d.width, d.height) * 0.25;
  return { id: newId(), type: "sticker", name: icon.replace(/-/g, " "), start, duration: 4, x: d.width / 2, y: d.height / 2, w: m, h: m, sticker: { icon, color, weight: 2 } };
}

/** Changes the canvas size and refits everything around the middle. */
export function resizeDoc(d: Doc, w: number, h: number) {
  const k = Math.min(w / d.width, h / d.height), fill = Math.max(w / d.width, h / d.height);
  for (const tr of d.tracks)
    for (const c of tr.clips) {
      if (c.type === "audio") continue;
      // Pictures that covered the old canvas should cover the new one too.
      const s = (c.type === "video" || c.type === "image" || c.type === "shape") && c.w >= d.width * 0.99 && c.h >= d.height * 0.99 ? fill : k;
      c.x = w / 2 + (c.x - d.width / 2) * s;
      c.y = h / 2 + (c.y - d.height / 2) * s;
      c.w *= s;
      c.h *= s;
      if (c.keys) for (const [p, ks] of Object.entries(c.keys)) for (const key of ks) {
        if (p === "x") key.v = w / 2 + (key.v - d.width / 2) * s;
        if (p === "y") key.v = h / 2 + (key.v - d.height / 2) * s;
      }
      if (c.text) for (const p of ["size", "stroke", "bgPad", "bgRadius"] as const) if (c.text[p]) c.text[p] = Math.max(p === "size" ? 1 : 0, c.text[p]! * s);
      if (c.shape) for (const p of ["strokeWidth", "radius"] as const) if (c.shape[p]) c.shape[p]! *= s;
      if (c.radius) c.radius *= s;
      if (c.border) c.border.width *= s;
      if (c.shadow) (c.shadow.x *= s), (c.shadow.y *= s), (c.shadow.blur *= s);
      for (const list of [c.strokes, c.eraser]) for (const st of list ?? []) st.size *= s;
    }
  d.width = w;
  d.height = h;
}

/** Swaps the content of a clip for another file and keeps its place, shape and timing. */
export function replaceMedia(c: Clip, a: AssetInfo) {
  if (a.kind !== "image" && a.kind !== "video") return;
  const want = c.w / c.h, has = (a.width ?? 1) / (a.height ?? 1), cut = want > has ? { l: 0, r: 0, t: (1 - has / want) / 2, b: (1 - has / want) / 2 } : { t: 0, b: 0, l: (1 - want / has) / 2, r: (1 - want / has) / 2 };
  if (c.shape) {
    const { kind, radius, stroke, strokeWidth } = c.shape;
    if (kind === "ellipse") c.mask = "circle";
    else if (radius) c.radius = radius;
    if (stroke && strokeWidth) c.border = { width: strokeWidth, color: stroke };
    delete c.shape;
  }
  for (const k of ["spots", "eraser", "freeze", "sticker"] as const) delete c[k];
  Object.assign(c, { type: a.kind, assetId: a.id, name: a.name, crop: cut });
  if (a.kind === "video") (c.in = 0), (c.duration = Math.min(c.duration, (a.duration ?? c.duration) / (c.speed ?? 1)));
}

/** Copies a finished design into the timeline at a given time. */
export function insertDoc(d: Doc, src: Doc, at: number): string[] {
  const s = structuredCloneSafe(src);
  if (s.width !== d.width || s.height !== d.height) resizeDoc(s, d.width, d.height);
  const ids: string[] = [], photo = isPhoto(d);
  if (s.background.type !== "none") s.tracks.unshift({ id: "bg", kind: "visual", name: "Background", clips: [{ ...shapeClip(d, 0, "rect"), name: "Background", w: d.width, h: d.height, duration: isPhoto(s) ? 5 : docLength(s), shape: { kind: "rect", fill: s.background } }] });
  for (const tr of s.tracks) {
    if (!tr.clips.length) continue;
    const clips = tr.clips.map((c) => ({ ...c, id: newId(), start: photo ? 0 : c.start + at }));
    ids.push(...clips.map((c) => c.id));
    const name = photo ? tr.name : `${TRACK_LABEL[tr.kind]} ${d.tracks.filter((t) => t.kind === tr.kind).length + 1}`;
    d.tracks.push({ ...tr, id: newId(), name, clips });
  }
  return ids;
}
const docLength = (d: Doc) => Math.max(0.1, ...d.tracks.flatMap((t) => t.clips.map(clipEnd)));
