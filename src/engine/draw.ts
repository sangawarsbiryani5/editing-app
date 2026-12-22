import type { Clip, Fill, ShapeKind, Stroke } from "./schema";
import { STICKERS } from "./stickers";

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(w: number, h: number): AnyCanvas {
  w = Math.max(1, Math.round(w)), (h = Math.max(1, Math.round(h)));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  (c.width = w), (c.height = h);
  return c;
}
export const ctx2d = (c: AnyCanvas, o?: CanvasRenderingContext2DSettings) => c.getContext("2d", o) as Ctx;

export function fillStyle(ctx: Ctx, f: Fill, w: number, h: number): string | CanvasGradient | null {
  if (f.type === "none") return null;
  if (f.type === "solid") return f.color;
  let g: CanvasGradient;
  if (f.type === "radial") g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
  else {
    const a = (f.angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), len = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    g = ctx.createLinearGradient(w / 2 - dx * len, h / 2 - dy * len, w / 2 + dx * len, h / 2 + dy * len);
  }
  g.addColorStop(0, f.from);
  g.addColorStop(1, f.to);
  return g;
}

function polygon(p: Path2D, w: number, h: number, pts: [number, number][]) {
  pts.forEach(([x, y], i) => (i ? p.lineTo(x * w, y * h) : p.moveTo(x * w, y * h)));
  p.closePath();
}
const regular = (n: number, inner = 1): [number, number][] =>
  Array.from({ length: inner < 1 ? n * 2 : n }, (_, i) => {
    const r = inner < 1 && i % 2 ? inner : 1, t = (i / (inner < 1 ? n * 2 : n)) * Math.PI * 2 - Math.PI / 2;
    return [0.5 + (Math.cos(t) * r) / 2, 0.5 + (Math.sin(t) * r) / 2];
  });

/** Outline of a shape in a w × h box. Shapes and masks share it. */
export function shapePath(kind: ShapeKind | "circle" | "rounded", w: number, h: number, radius = 0): Path2D {
  const p = new Path2D(), m = Math.min(w, h);
  switch (kind) {
    case "rect": radius ? p.roundRect(0, 0, w, h, Math.min(radius, m / 2)) : p.rect(0, 0, w, h); break;
    case "rounded": p.roundRect(0, 0, w, h, radius ? Math.min(radius, m / 2) : m * 0.12); break;
    case "circle": p.arc(w / 2, h / 2, m / 2, 0, Math.PI * 2); break;
    case "ellipse": p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case "ring": p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); p.closePath(); p.moveTo(w / 2 + w * 0.36, h / 2); p.ellipse(w / 2, h / 2, w * 0.36, h * 0.36, 0, 0, Math.PI * 2); break;
    case "frame": { const b = m * 0.06; p.rect(0, 0, w, h); p.rect(b, b, w - 2 * b, h - 2 * b); break; }
    case "triangle": polygon(p, w, h, [[0.5, 0], [1, 1], [0, 1]]); break;
    case "diamond": polygon(p, w, h, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]); break;
    case "pentagon": polygon(p, w, h, regular(5)); break;
    case "hexagon": polygon(p, w, h, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]); break;
    case "star": polygon(p, w, h, regular(5, 0.42)); break;
    case "burst": polygon(p, w, h, regular(16, 0.82)); break;
    case "arrow": polygon(p, w, h, [[0, 0.32], [0.6, 0.32], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.68], [0, 0.68]]); break;
    case "line": p.roundRect(0, 0, w, h, m / 2); break;
    case "heart":
      p.moveTo(w * 0.5, h);
      p.bezierCurveTo(w * -0.25, h * 0.5, w * 0.02, h * -0.12, w * 0.5, h * 0.22);
      p.bezierCurveTo(w * 0.98, h * -0.12, w * 1.25, h * 0.5, w * 0.5, h);
      break;
    case "bubble":
      p.roundRect(0, 0, w, h * 0.8, Math.min(w, h) * 0.18);
      polygon(p, w, h, [[0.18, 0.78], [0.42, 0.78], [0.2, 1]]);
      break;
  }
  return p;
}

export function drawShape(ctx: Ctx, c: Clip, w: number, h: number, s: number) {
  const { kind, fill, stroke, strokeWidth = 0, radius = 0 } = c.shape!;
  const path = shapePath(kind, w, h, radius * s), style = fillStyle(ctx, fill, w, h);
  if (style) (ctx.fillStyle = style), ctx.fill(path, kind === "ring" || kind === "frame" ? "evenodd" : "nonzero");
  if (stroke && strokeWidth) {
    // Kept inside the shape, so the outline never leaves the layer box.
    ctx.save();
    ctx.clip(path, kind === "ring" || kind === "frame" ? "evenodd" : "nonzero");
    ctx.lineWidth = strokeWidth * s * 2;
    ctx.strokeStyle = stroke;
    ctx.stroke(path);
    ctx.restore();
  }
}

export function drawSticker(ctx: Ctx, c: Clip, w: number, h: number) {
  const nodes = STICKERS[c.sticker!.icon];
  if (!nodes) return;
  const k = Math.min(w, h) / 24;
  ctx.save();
  ctx.translate((w - 24 * k) / 2, (h - 24 * k) / 2);
  ctx.scale(k, k);
  ctx.strokeStyle = ctx.fillStyle = c.sticker!.color;
  ctx.lineWidth = c.sticker!.weight ?? 2;
  ctx.lineCap = ctx.lineJoin = "round";
  for (const [tag, a] of nodes) {
    const n = (key: string) => Number(a[key] ?? 0);
    const p = tag === "path" ? new Path2D(a.d) : new Path2D();
    if (tag === "circle") p.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
    else if (tag === "ellipse") p.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, Math.PI * 2);
    else if (tag === "rect") p.roundRect(n("x"), n("y"), n("width"), n("height"), n("rx"));
    else if (tag === "line") p.moveTo(n("x1"), n("y1")), p.lineTo(n("x2"), n("y2"));
    else if (tag === "polyline" || tag === "polygon") {
      const v = a.points.trim().split(/[\s,]+/).map(Number);
      for (let i = 0; i < v.length; i += 2) i ? p.lineTo(v[i], v[i + 1]) : p.moveTo(v[i], v[i + 1]);
      if (tag === "polygon") p.closePath();
    }
    ctx.stroke(p);
    if (a.fill === "currentColor") ctx.fill(p);
  }
  ctx.restore();
}

/** Smooth freehand strokes. `s` is the scale from canvas pixels to output pixels. */
export function drawStrokes(ctx: Ctx, strokes: Stroke[], w: number, h: number, s: number, forceErase = false) {
  for (const k of strokes) {
    const p = k.pts, size = Math.max(0.5, k.size * s);
    ctx.save();
    ctx.globalCompositeOperation = k.erase || forceErase ? "destination-out" : "source-over";
    ctx.strokeStyle = ctx.fillStyle = forceErase || k.erase ? "#000" : k.color;
    ctx.lineWidth = size;
    ctx.lineCap = ctx.lineJoin = "round";
    if (k.soft) (ctx.shadowColor = ctx.strokeStyle as string), (ctx.shadowBlur = size * k.soft), (ctx.lineWidth = size * (1 - k.soft * 0.6));
    ctx.beginPath();
    if (p.length <= 2) {
      ctx.arc(p[0] * w, p[1] * h, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(p[0] * w, p[1] * h);
      for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i] * w, p[i + 1] * h, ((p[i] + p[i + 2]) / 2) * w, ((p[i + 1] + p[i + 3]) / 2) * h);
      ctx.lineTo(p[p.length - 2] * w, p[p.length - 1] * h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Blemish, red-eye and whitening touch-ups. Positions are fractions of the picture, radii fractions of its width. */
export function applySpots(ctx: Ctx, spots: NonNullable<Clip["spots"]>, w: number, h: number) {
  for (const sp of spots) {
    const r = Math.max(2, sp.r * w), x = Math.round(sp.x * w - r), y = Math.round(sp.y * h - r), d = Math.ceil(r * 2);
    if (sp.kind === "heal") {
      // Copies nearby clean skin through a soft round mask.
      const patch = makeCanvas(d, d), pc = ctx2d(patch);
      pc.drawImage(ctx.canvas, Math.round((sp.sx ?? sp.x) * w - r), Math.round((sp.sy ?? sp.y) * h - r), d, d, 0, 0, d, d);
      pc.globalCompositeOperation = "destination-in";
      const g = pc.createRadialGradient(r, r, r * 0.45, r, r, r);
      g.addColorStop(0, "#000");
      g.addColorStop(1, "#0000");
      pc.fillStyle = g;
      pc.fillRect(0, 0, d, d);
      ctx.drawImage(patch, x, y);
      continue;
    }
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(w, x + d), y1 = Math.min(h, y + d);
    if (x1 <= x0 || y1 <= y0) continue;
    const img = ctx.getImageData(x0, y0, x1 - x0, y1 - y0), px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      const dx = x0 + ((i / 4) % img.width) - (x + r), dy = y0 + Math.floor(i / 4 / img.width) - (y + r);
      const m = Math.min(1, Math.max(0, (1 - Math.hypot(dx, dy) / r) * 2.5));
      if (!m) continue;
      const [R, G, B] = [px[i], px[i + 1], px[i + 2]];
      if (sp.kind === "redeye") {
        const red = Math.min(1, Math.max(0, (R / Math.max(1, (G + B) / 2) - 1.4) * 2)) * m, k = ((G + B) / 2) * 0.8;
        px[i] = R + (k - R) * red;
        px[i + 1] = G + (k - G) * red * 0.5;
        px[i + 2] = B + (k - B) * red * 0.5;
      } else {
        const L = 0.3 * R + 0.59 * G + 0.11 * B, bright = Math.min(1, Math.max(0, (L - 70) / 60)) * m * 0.75;
        [R, G, B].forEach((v, k) => (px[i + k] = v + ((L + (v - L) * 0.35) * 1.12 - v) * bright));
      }
    }
    ctx.putImageData(img, x0, y0);
  }
}

/** Finds the neighbouring patch whose edge matches best, for the blemish tool. */
export function findHealSource(ctx: Ctx, x: number, y: number, r: number) {
  const { width: W, height: H } = ctx.canvas, R = Math.max(2, r * W), n = 20;
  const ring = (cx: number, cy: number) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, px = Math.round(cx + Math.cos(a) * R), py = Math.round(cy + Math.sin(a) * R);
      const d = ctx.getImageData(Math.min(W - 1, Math.max(0, px)), Math.min(H - 1, Math.max(0, py)), 1, 1).data;
      out.push(d[0], d[1], d[2]);
    }
    return out;
  };
  const want = ring(x * W, y * H);
  let best = { sx: x, sy: y }, score = Infinity;
  for (const dist of [2.2, 3.2])
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, cx = x * W + Math.cos(a) * R * dist, cy = y * H + Math.sin(a) * R * dist;
      if (cx < R || cy < R || cx > W - R || cy > H - R) continue;
      const got = ring(cx, cy), e = got.reduce((s, v, k) => s + (v - want[k]) ** 2, 0);
      if (e < score) (score = e), (best = { sx: cx / W, sy: cy / H });
    }
  return best;
}
