import type { Clip, Doc } from "@/engine/schema";
import { textHeight } from "@/engine/text";
import { newId } from "@/engine/ops";

const rad = (deg = 0) => (deg * Math.PI) / 180;
export const rotate = (x: number, y: number, deg = 0): [number, number] => [x * Math.cos(rad(deg)) - y * Math.sin(rad(deg)), x * Math.sin(rad(deg)) + y * Math.cos(rad(deg))];

/** Canvas point to a point in the clip's own box, as fractions. */
export function toBox(c: Clip, x: number, y: number): [number, number] {
  const [dx, dy] = rotate(x - c.x, y - c.y, -(c.rotation ?? 0));
  const fx = dx / c.w + 0.5, fy = dy / c.h + 0.5;
  return [c.flipH ? 1 - fx : fx, c.flipV ? 1 - fy : fy];
}
export const hits = (c: Clip, x: number, y: number, slack = 0) => {
  const [dx, dy] = rotate(x - c.x, y - c.y, -(c.rotation ?? 0));
  return Math.abs(dx) <= c.w / 2 + slack && Math.abs(dy) <= c.h / 2 + slack;
};

type Crop = { l: number; t: number; r: number; b: number };
const NONE: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** The clip with its crop removed, at the same scale and place. */
export function uncropped(c: Clip): Clip {
  const k = c.crop ?? NONE, w = c.w / (1 - k.l - k.r), h = c.h / (1 - k.t - k.b);
  const fx = c.flipH ? -1 : 1, fy = c.flipV ? -1 : 1, [dx, dy] = rotate(((k.r - k.l) / 2) * w * fx, ((k.b - k.t) / 2) * h * fy, c.rotation);
  const out: Clip = { ...c, w, h, x: c.x + dx, y: c.y + dy };
  delete out.crop;
  return out;
}

export function applyCrop(c: Clip, k: Crop) {
  const full = uncropped(c), old = c.crop ?? NONE;
  const fx = c.flipH ? -1 : 1, fy = c.flipV ? -1 : 1, [dx, dy] = rotate(((k.l - k.r) / 2) * full.w * fx, ((k.t - k.b) / 2) * full.h * fy, c.rotation);
  for (const s of c.eraser ?? []) for (let i = 0; i < s.pts.length; i += 2) {
    s.pts[i] = (old.l + s.pts[i] * (1 - old.l - old.r) - k.l) / (1 - k.l - k.r);
    s.pts[i + 1] = (old.t + s.pts[i + 1] * (1 - old.t - old.b) - k.t) / (1 - k.t - k.b);
  }
  Object.assign(c, { x: full.x + dx, y: full.y + dy, w: full.w * (1 - k.l - k.r), h: full.h * (1 - k.t - k.b) });
  if (k.l || k.t || k.r || k.b) c.crop = { l: k.l, t: k.t, r: k.r, b: k.b };
  else delete c.crop;
}

/** Cuts the whole canvas down to a box. */
export function cropCanvas(d: Doc, x: number, y: number, w: number, h: number) {
  for (const tr of d.tracks) for (const c of tr.clips) (c.x -= x), (c.y -= y);
  d.width = Math.max(16, Math.round(w));
  d.height = Math.max(16, Math.round(h));
}

export function rotateCanvas(d: Doc) {
  const { width: W, height: H } = d;
  for (const tr of d.tracks) for (const c of tr.clips) {
    [c.x, c.y] = [H - c.y, c.x];
    c.rotation = norm((c.rotation ?? 0) + 90);
  }
  (d.width = H), (d.height = W);
}
export const norm = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

const coverScale = (w: number, h: number, deg: number) => {
  const a = Math.abs(rad(deg));
  return Math.cos(a) + Math.sin(a) * Math.max(w / h, h / w);
};
/** Tilts a picture and enlarges it just enough that no corner shows. */
export function straighten(c: Clip, deg: number) {
  const k = coverScale(c.w, c.h, deg) / (Math.abs(c.rotation ?? 0) <= 45 ? coverScale(c.w, c.h, c.rotation ?? 0) : 1);
  (c.w *= k), (c.h *= k), (c.rotation = deg);
}

export function fitText(c: Clip) {
  if (c.text) c.h = textHeight(c.text, c.w);
}

export function scaleText(c: Clip, k: number) {
  if (!c.text) return;
  for (const p of ["size", "stroke", "bgPad", "bgRadius"] as const) if (c.text[p]) c.text[p] = p === "size" ? Math.max(1, c.text[p]! * k) : c.text[p]! * k;
}

export const drawLayer = (d: Doc, start: number, duration: number): Clip => ({ id: newId(), type: "draw", name: "Drawing", start, duration, x: d.width / 2, y: d.height / 2, w: d.width, h: d.height, strokes: [] });
