import type { Clip, Doc, Key, Track } from "./schema";

export const EPS = 1e-4;
export const clipEnd = (c: Clip) => c.start + c.duration;
export const speedOf = (c: Clip) => (c.freeze ? 0 : (c.speed ?? 1));
/** Position in the source file for a point on the timeline. */
export const sourceTime = (c: Clip, t: number) => (c.in ?? 0) + (t - c.start) * speedOf(c);

export function docDuration(d: Doc) {
  let end = 0;
  for (const t of d.tracks) for (const c of t.clips) end = Math.max(end, clipEnd(c));
  return end;
}

/** The clip that ends exactly where this one starts, on the same track. */
export const prevClip = (tr: Track, c: Clip) => tr.clips.find((o) => o !== c && Math.abs(clipEnd(o) - c.start) < 0.01);
export const nextClip = (tr: Track, c: Clip) => tr.clips.find((o) => o !== c && Math.abs(o.start - clipEnd(c)) < 0.01);

const EASE = {
  linear: (p: number) => p,
  in: (p: number) => p * p * p,
  out: (p: number) => 1 - (1 - p) ** 3,
  "in-out": (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  hold: () => 0,
};
export const ease = (name: keyof typeof EASE, p: number) => EASE[name](Math.min(1, Math.max(0, p)));

export function keyValue(keys: Key[], t: number) {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t < b.t) return a.v + (b.v - a.v) * ease(a.ease, (t - a.t) / (b.t - a.t));
  }
  return keys[keys.length - 1].v;
}

/** Properties that can carry keyframes, besides every adjustment as "adjust.<name>". */
export const KEYABLE = ["x", "y", "scale", "rotation", "opacity", "volume"] as const;

/** The clip with its keyframes applied at a time measured from the start of the clip. */
export function resolve(c: Clip, local: number): Clip {
  if (!c.keys) return c;
  let out = c, adjust = c.adjust;
  for (const [prop, keys] of Object.entries(c.keys)) {
    if (!keys.length) continue;
    const v = keyValue(keys, local);
    if (prop.startsWith("adjust.")) adjust = { ...adjust, [prop.slice(7)]: v };
    else if (prop === "scale") {
      const k = Math.max(0.001, v), x = c.text;
      out = { ...out, w: Math.max(1, c.w * k), h: Math.max(1, c.h * k) };
      if (x) out.text = { ...x, size: x.size * k, stroke: (x.stroke ?? 0) * k, bgPad: (x.bgPad ?? 0) * k, bgRadius: (x.bgRadius ?? 0) * k };
    }
    else out = { ...out, [prop]: prop === "opacity" ? Math.min(1, Math.max(0, v)) : v };
  }
  return adjust === c.adjust ? out : { ...out, adjust };
}

export const canSound = (c: Clip) => (c.type === "video" || c.type === "audio") && !c.muted && !c.freeze;

const DUCK_LEVEL = 0.22, DUCK_RAMP = 0.3;

/** Loudness of a clip at time t. The preview and the export both use this, so they sound the same. */
export function gainAt(doc: Doc, tr: Track, c: Clip, t: number) {
  if (tr.muted || !canSound(c)) return 0;
  const local = t - c.start;
  if (local < 0 || local > c.duration) return 0;
  let g = c.keys?.volume?.length ? keyValue(c.keys.volume, local) : (c.volume ?? 1);
  if (c.fadeIn) g *= Math.min(1, local / c.fadeIn);
  if (c.fadeOut) g *= Math.min(1, (c.duration - local) / c.fadeOut);
  if (c.duck) {
    let near = Infinity;
    for (const o of doc.tracks) {
      if (o === tr || o.muted) continue;
      for (const v of o.clips) if (canSound(v) && !v.duck && (v.volume ?? 1) > 0) near = Math.min(near, Math.max(v.start - t, t - clipEnd(v), 0));
    }
    g *= DUCK_LEVEL + (1 - DUCK_LEVEL) * Math.min(1, near / DUCK_RAMP);
  }
  return Math.max(0, g);
}

export const snapToFrame = (t: number, fps: number) => Math.round(t * fps) / fps;

export function timecode(t: number, fps: number) {
  const f = Math.round(t * fps), s = Math.floor(f / fps), p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 60))}:${p(s % 60)}:${p(Math.floor(f - s * fps))}`;
}
