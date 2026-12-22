import { effectiveAdjust, type Lut } from "./adjust";
import { applySpots, ctx2d, drawShape, drawSticker, drawStrokes, fillStyle, makeCanvas, shapePath, type AnyCanvas, type Ctx } from "./draw";
import { Fx } from "./gl";
import type { Clip, Doc, Track, TransitionType } from "./schema";
import { drawText } from "./text";
import { clipEnd, EPS, ease, nextClip, prevClip, resolve, sourceTime } from "./timing";

export type Picture = { image: CanvasImageSource; width: number; height: number };

/** Where pixels come from. The live preview and the exporter each supply their own. */
export interface Sources {
  image(assetId: string): Picture | null;
  video(clip: Clip, time: number): Picture | null;
  lut(assetId: string): Lut | null;
}

/** What a transition or animation does to a clip at one moment. */
type Mod = { alpha: number; dx: number; dy: number; scale: number; rot: number; blur: number; glitch: number; clip?: Path2D };
const still = (): Mod => ({ alpha: 1, dx: 0, dy: 0, scale: 1, rot: 0, blur: 0, glitch: 0 });

function transitionMod(type: TransitionType, p: number, side: "in" | "out", W: number, H: number, covered: boolean): Mod {
  const m = still(), e = ease("in-out", p), inn = side === "in", q = inn ? 1 - e : e;
  switch (type) {
    case "dissolve": m.alpha = inn ? p : covered ? 1 : 1 - p; break;
    case "fade": m.alpha = inn ? Math.max(0, p * 2 - 1) : Math.max(0, 1 - p * 2); break;
    case "slide-left": if (inn) m.dx = W * q; break;
    case "slide-right": if (inn) m.dx = -W * q; break;
    case "slide-up": if (inn) m.dy = H * q; break;
    case "slide-down": if (inn) m.dy = -H * q; break;
    case "push": m.dx = inn ? W * q : -W * q; break;
    case "wipe-right": if (inn) (m.clip = new Path2D()).rect(0, 0, W * e, H); break;
    case "wipe-down": if (inn) (m.clip = new Path2D()).rect(0, 0, W, H * e); break;
    case "iris": if (inn) (m.clip = new Path2D()).arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e, 0, Math.PI * 2); break;
    case "zoom": m.scale = inn ? 0.6 + 0.4 * e : 1 + 0.7 * e; m.alpha = inn ? Math.min(1, p * 1.6) : 1; break;
    case "spin": m.rot = inn ? -90 * q : 90 * q; m.scale = 1 - 0.5 * q; m.alpha = inn ? Math.min(1, p * 2) : 1 - e; break;
    case "blur": m.blur = Math.sin(Math.min(1, p) * Math.PI) * Math.max(W, H) * 0.02; m.alpha = inn ? Math.min(1, Math.max(0, p * 2 - 0.5)) : 1; break;
    case "glitch": m.glitch = Math.sin(p * Math.PI) * 100; m.alpha = inn ? (Math.sin(p * 40) * 0.25 + p > 0.5 ? 1 : 0) : 1; break;
  }
  return m;
}

/** An outgoing clip with nothing behind the change leaves the way an incoming one arrives. */
const exitMod = (type: TransitionType, p: number, W: number, H: number) => transitionMod(type, type === "fade" ? 1 - p / 2 : 1 - p, "in", W, H, false);

function animate(c: Clip, local: number, m: Mod) {
  const a = c.anim;
  if (!a) return;
  const step = (kind: string, p: number) => {
    const q = 1 - ease("out", p), size = c.text?.size ?? c.h;
    if (kind === "fade") m.alpha *= p;
    else if (kind === "rise") (m.alpha *= Math.min(1, p * 1.5)), (m.dy += size * 0.8 * q);
    else if (kind === "drop") (m.alpha *= Math.min(1, p * 1.5)), (m.dy -= size * 0.8 * q);
    else if (kind === "pop") {
      const k = p - 1, back = 1 + 2.7 * k ** 3 + 1.7 * k ** 2;
      (m.alpha *= Math.min(1, p * 3)), (m.scale *= 0.4 + 0.6 * back);
    } else if (kind === "blur") (m.alpha *= p), (m.blur += size * 0.35 * q);
  };
  const d = Math.min(a.duration, c.duration / 2);
  if (local < d) step(a.in, Math.max(0, local / d));
  if (local > c.duration - d) step(a.out, Math.max(0, (c.duration - local) / d));
}

const covers = (a: Clip, b: Clip) =>
  !a.rotation && (a.opacity ?? 1) === 1 && (a.mask ?? "none") === "none" && a.x - a.w / 2 <= b.x - b.w / 2 + 1 && a.x + a.w / 2 >= b.x + b.w / 2 - 1 && a.y - a.h / 2 <= b.y - b.h / 2 + 1 && a.y + a.h / 2 >= b.y + b.h / 2 - 1;

export type Active = { clip: Clip; mod: Mod; local: number };

/** Clips a track shows at time t, in drawing order, with transitions worked out. */
export function activeClips(doc: Doc, tr: Track, t: number): Active[] {
  const out: Active[] = [], W = doc.width, H = doc.height;
  for (const c of tr.clips) {
    if (c.type === "audio") continue;
    const local = t - c.start;
    if (local >= -EPS && local < c.duration - EPS) {
      const m = still(), i = c.transIn, prev = i && prevClip(tr, c), o = c.transOut;
      if (i && local < i.duration) {
        const p = Math.max(0, local / i.duration);
        if (prev) {
          // The outgoing clip keeps running past its cut while the new one arrives.
          const om = transitionMod(i.type, p, "out", W, H, covers(c, prev)), ol = t - prev.start;
          out.push({ clip: resolve(prev, ol), mod: om, local: ol });
        }
        Object.assign(m, transitionMod(i.type, !prev && i.type === "fade" ? 0.5 + p / 2 : p, "in", W, H, false));
      } else if (o && local > c.duration - o.duration && !nextClip(tr, c)) {
        Object.assign(m, exitMod(o.type, 1 - (c.duration - local) / o.duration, W, H));
      }
      animate(c, local, m);
      out.push({ clip: resolve(c, local), mod: m, local });
    }
  }
  return out;
}

/** True when a clip is on screen at t, including the overlap a transition adds. */
export const visibleUntil = (tr: Track, c: Clip) => clipEnd(c) + (nextClip(tr, c)?.transIn?.duration ?? 0);

export class Compositor {
  private fx?: Fx;
  private tile = makeCanvas(1, 1);
  private stage = makeCanvas(1, 1);
  private textCache = new WeakMap<object, { key: string; canvas: AnyCanvas }>();
  private photoCache = new WeakMap<object, { key: string; canvas: AnyCanvas }>();
  fxError: string | null = null;

  private getFx() {
    if (this.fx?.lost) this.fx = undefined;
    try {
      return (this.fx ??= new Fx());
    } catch (e: any) {
      this.fxError = e.message;
      return null;
    }
  }

  render(ctx: Ctx, doc: Doc, t: number, src: Sources, scale: number, skip?: string) {
    const W = doc.width * scale, H = doc.height * scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = "high";
    const bg = fillStyle(ctx, doc.background, W, H);
    if (bg) (ctx.fillStyle = bg), ctx.fillRect(0, 0, W, H);
    for (const tr of doc.tracks) {
      if (tr.hidden || tr.kind === "audio") continue;
      for (const a of activeClips(doc, tr, t)) if (a.clip.id !== skip) this.clip(ctx, doc, a, t, src, scale);
    }
  }

  private fresh(which: "tile" | "stage", w: number, h: number) {
    const c = this[which], ctx = ctx2d(c, which === "tile" ? { willReadFrequently: false } : undefined);
    if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
    else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
    }
    ctx.imageSmoothingQuality = "high";
    return ctx;
  }

  private clip(out: Ctx, doc: Doc, { clip: c, mod: m, local }: Active, t: number, src: Sources, s: number) {
    const alpha = (c.opacity ?? 1) * m.alpha;
    if (alpha <= 0.001) return;
    // Text and strokes may reach past their box, so they get room around it.
    const pad = c.type === "text" ? Math.ceil((c.text!.size * 0.6 + (c.text!.stroke ?? 0) + (c.text!.bgPad ?? 0)) * s) : 0;
    const w = Math.max(1, Math.round(c.w * s)), h = Math.max(1, Math.round(c.h * s)), tw = Math.min(8192, w + pad * 2), th = Math.min(8192, h + pad * 2);

    let pic: Picture | null = null;
    if (c.type === "image" && c.assetId) pic = src.image(c.assetId);
    else if (c.type === "video") pic = src.video(c, sourceTime(c, t));
    if ((c.type === "image" || c.type === "video") && !pic) return;

    const adjust = effectiveAdjust(c), lut = c.lut && src.lut(c.lut.assetId);
    const needsFx = !!(adjust || c.curves || c.chroma || lut || m.blur || m.glitch);
    const masked = (c.mask ?? "none") !== "none" || !!c.radius || !!c.border;
    let image: CanvasImageSource;
    const cr = c.crop ?? { l: 0, t: 0, r: 0, b: 0 };

    const direct = pic && !needsFx && !masked && !c.eraser?.length && !c.spots?.length && !c.shadow;
    if (direct) {
      this.place(out, doc, c, m, alpha, s, () => out.drawImage(pic!.image, cr.l * pic!.width, cr.t * pic!.height, Math.max(1, (1 - cr.l - cr.r) * pic!.width), Math.max(1, (1 - cr.t - cr.b) * pic!.height), -w / 2, -h / 2, w, h));
      return;
    }

    // Photos stay cached until the clip itself changes, so dragging another layer stays quick.
    const cacheable = c.type === "image" && !c.keys && !m.blur && !m.glitch && !(adjust && (adjust.grain || adjust.vhs || adjust.glitch) && doc.kind === "video");
    const cacheKey = `${w}x${h}${lut ? "L" : ""}`, hit = cacheable && this.photoCache.get(c);
    if (hit && hit.key === cacheKey) image = hit.canvas;
    else {
      image = this.paint(c, tw, th, pad, w, h, s, local, pic, cr);
      if (needsFx) {
        const fx = this.getFx();
        if (fx) image = fx.apply(image as TexImageSource, tw, th, {
          adjust: m.glitch ? { ...adjust, glitch: Math.max(adjust?.glitch ?? 0, m.glitch) } : adjust,
          curves: c.curves, chroma: c.chroma, lut: lut ? { lut, amount: c.lut!.amount } : null,
          blurPx: m.blur * s, time: doc.kind === "photo" ? 1 : t, scale: Math.max(tw, th) / 1080,
        });
      }
      if (masked) image = this.shapeEdges(image, c, tw, th, s);
      if (cacheable) {
        const keep = makeCanvas(tw, th);
        ctx2d(keep).drawImage(image, 0, 0);
        this.photoCache.set(c, { key: cacheKey, canvas: keep });
        image = keep;
      }
    }
    this.place(out, doc, c, m, alpha, s, () => {
      if (c.shadow) {
        // Shadow offsets ignore the canvas transform, so they are scaled by hand.
        (out.shadowColor = c.shadow.color), (out.shadowBlur = c.shadow.blur * s), (out.shadowOffsetX = c.shadow.x * s), (out.shadowOffsetY = c.shadow.y * s);
      }
      out.drawImage(image, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
    });
  }

  /** The clip's own content, unrotated, at output size. */
  private paint(c: Clip, tw: number, th: number, pad: number, w: number, h: number, s: number, local: number, pic: Picture | null, cr: { l: number; t: number; r: number; b: number }): CanvasImageSource {
    if (c.type === "text") {
      const moving = ["typewriter", "words", "karaoke"].includes(c.anim?.in ?? ""), key = `${tw}x${th}`, hit = this.textCache.get(c.text!);
      if (!moving && hit?.key === key) return hit.canvas;
      const canvas = moving ? null : makeCanvas(tw, th), ctx = canvas ? ctx2d(canvas) : this.fresh("tile", tw, th);
      ctx.translate(pad, pad);
      drawText(ctx, c, w, h, s, local);
      if (canvas) this.textCache.set(c.text!, { key, canvas });
      return ctx.canvas;
    }
    const ctx = this.fresh("tile", tw, th);
    if (pic) {
      ctx.drawImage(pic.image, cr.l * pic.width, cr.t * pic.height, Math.max(1, (1 - cr.l - cr.r) * pic.width), Math.max(1, (1 - cr.t - cr.b) * pic.height), 0, 0, w, h);
      // Touch-ups are stored against the whole picture, so they stay put when the crop changes.
      const kx = 1 - cr.l - cr.r, ky = 1 - cr.t - cr.b, fx = (v: number) => (v - cr.l) / kx, fy = (v: number) => (v - cr.t) / ky;
      if (c.spots?.length) applySpots(ctx, c.spots.map((p) => ({ ...p, x: fx(p.x), y: fy(p.y), r: p.r / kx, ...(p.sx === undefined ? {} : { sx: fx(p.sx), sy: fy(p.sy!) }) })), w, h);
    } else if (c.type === "shape") drawShape(ctx, c, w, h, s);
    else if (c.type === "sticker") drawSticker(ctx, c, w, h);
    if (c.strokes) drawStrokes(ctx, c.strokes, w, h, s);
    if (c.eraser?.length) drawStrokes(ctx, c.eraser, w, h, s, true);
    return ctx.canvas;
  }

  private shapeEdges(image: CanvasImageSource, c: Clip, w: number, h: number, s: number) {
    const ctx = this.fresh("stage", w, h), mask = c.mask ?? "none", r = (c.radius ?? 0) * s;
    ctx.save();
    const path = mask === "none" ? shapePath("rect", w, h, r) : shapePath(mask, w, h, r);
    ctx.clip(path);
    ctx.drawImage(image, 0, 0, w, h);
    if (c.border?.width) (ctx.lineWidth = c.border.width * s * 2), (ctx.strokeStyle = c.border.color), ctx.stroke(path);
    ctx.restore();
    return ctx.canvas;
  }

  private place(ctx: Ctx, doc: Doc, c: Clip, m: Mod, alpha: number, s: number, draw: () => void) {
    ctx.save();
    if (m.clip) ctx.scale(s, s), ctx.clip(m.clip), ctx.scale(1 / s, 1 / s);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = c.blend ?? "source-over";
    if (m.scale !== 1 || m.rot) {
      // Transitions turn around the middle of the canvas. Clip animations turn around the clip.
      const own = c.anim && !m.rot, cx = (own ? c.x : doc.width / 2) * s, cy = (own ? c.y : doc.height / 2) * s;
      ctx.translate(cx, cy);
      ctx.rotate((m.rot * Math.PI) / 180);
      ctx.scale(m.scale, m.scale);
      ctx.translate(-cx, -cy);
    }
    ctx.translate((c.x + m.dx) * s, (c.y + m.dy) * s);
    ctx.rotate(((c.rotation ?? 0) * Math.PI) / 180);
    ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
    draw();
    ctx.restore();
  }

  dispose() {
    this.fx?.dispose();
  }
}
