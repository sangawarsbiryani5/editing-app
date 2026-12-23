import type { Clip, TextStyle } from "./schema";
import { ctx2d, makeCanvas, type Ctx } from "./draw";
import { ease } from "./timing";

export const FONTS = [
  { name: "Poppins", weights: [400, 600, 800], hindi: true }, { name: "Inter", weights: [400, 600, 800] }, { name: "Mukta", weights: [400, 700], hindi: true },
  { name: "Baloo 2", weights: [500, 800], hindi: true }, { name: "Anton", weights: [400] }, { name: "Bebas Neue", weights: [400] }, { name: "Oswald", weights: [400, 700] },
  { name: "Archivo Black", weights: [400] }, { name: "Playfair Display", weights: [400, 700, 900] }, { name: "DM Serif Display", weights: [400] }, { name: "Lora", weights: [400, 700] },
  { name: "Rozha One", weights: [400], hindi: true }, { name: "Yatra One", weights: [400], hindi: true }, { name: "Caveat", weights: [400, 700] }, { name: "Pacifico", weights: [400] }, { name: "Space Mono", weights: [400, 700] },
];

export const fontString = (s: TextStyle, px: number) => `${s.italic ? "italic " : ""}${s.weight} ${px}px "${s.font}", "Mukta", sans-serif`;

type Word = { text: string; x: number; w: number; index: number };
type Layout = { lines: { words: Word[]; x: number; w: number; y: number }[]; width: number; height: number; words: number; ascent: number };

const spacingOf = (s: TextStyle, k: number) => (s.spacing / 1000) * s.size * k;

export function layoutText(ctx: Ctx, s: TextStyle, width: number, k: number): Layout {
  ctx.font = fontString(s, s.size * k);
  ctx.letterSpacing = `${spacingOf(s, k)}px`;
  const measure = (t: string) => ctx.measureText(t).width, pad = (s.bg ? (s.bgPad ?? 0) : 0) * k, room = Math.max(1, width - pad * 2);
  const source = s.upper ? s.text.toLocaleUpperCase() : s.text, rows: string[] = [];
  for (const para of source.split("\n")) {
    let row = "";
    for (const word of para.split(/ +/)) {
      const next = row ? row + " " + word : word;
      if (row && measure(next) > room) rows.push(row), (row = word);
      else row = next;
      // A single word wider than the box breaks between characters.
      while (measure(row) > room && [...row].length > 1) {
        const ch = graphemes(row);
        let n = ch.length - 1;
        while (n > 1 && measure(ch.slice(0, n).join("")) > room) n--;
        if (n < 1 || n === ch.length) break;
        rows.push(ch.slice(0, n).join(""));
        row = ch.slice(n).join("");
      }
    }
    rows.push(row);
  }
  const lh = s.size * s.lineHeight * k, m = ctx.measureText("Hg");
  let index = 0;
  const lines = rows.map((row, i) => {
    const w = measure(row) - (row ? spacingOf(s, k) : 0);
    const x = s.align === "left" ? pad : s.align === "right" ? width - pad - w : (width - w) / 2;
    let at = 0;
    const words = row.split(" ").filter(Boolean).map((text) => {
      const pos = row.indexOf(text, at);
      at = pos + text.length;
      return { text, x: x + (pos ? measure(row.slice(0, pos)) : 0), w: measure(text), index: index++ };
    });
    return { words, x, w, y: pad + i * lh };
  });
  return { lines, width, height: rows.length * lh + pad * 2, words: index, ascent: (lh - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent };
}

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const graphemes = (t: string) => (segmenter ? Array.from(segmenter.segment(t), (s) => s.segment) : [...t]);

let scratch: Ctx | undefined;
/** Height the text needs at a given box width, in canvas pixels. */
export function textHeight(s: TextStyle, width: number) {
  scratch ??= ctx2d(makeCanvas(4, 4));
  return Math.max(s.size * 0.5, layoutText(scratch, s, width, 1).height);
}

/** Draws text into a w × h box. `local` drives word and typewriter animations. */
export function drawText(ctx: Ctx, c: Clip, w: number, h: number, k: number, local: number) {
  const s = c.text!, lay = layoutText(ctx, s, w, k), top = (h - lay.height) / 2, lh = s.size * s.lineHeight * k;
  const kind = c.anim?.in, dur = c.anim?.duration ?? 0.5;
  // Captions spread their words over the whole clip. Titles reveal them during the intro.
  const span = c.caption || kind === "karaoke" ? c.duration : dur;
  const total = lay.lines.reduce((n, l) => n + l.words.reduce((m, x) => m + x.text.length, 0), 0) || 1;
  if (s.bg) {
    const pad = (s.bgPad ?? 0) * k, r = (s.bgRadius ?? 0) * k;
    ctx.fillStyle = s.bg;
    for (const l of lay.lines) {
      if (!l.words.length) continue;
      ctx.beginPath();
      ctx.roundRect(l.x - pad, top + l.y - pad * 0.35, l.w + pad * 2, lh + pad * 0.7, Math.min(r, lh / 2));
      ctx.fill();
    }
  }
  let paint: string | CanvasGradient = s.color;
  if (s.gradient) {
    const g = ctx.createLinearGradient(0, top, 0, top + lay.height);
    g.addColorStop(0.15, s.color);
    g.addColorStop(0.85, s.gradient);
    paint = g;
  }
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  let seen = 0;
  for (const l of lay.lines)
    for (const word of l.words) {
      const from = (seen / total) * span, to = ((seen + word.text.length) / total) * span;
      seen += word.text.length;
      let text = word.text, alpha = 1, dy = 0, scale = 1, fill = paint;
      if (kind === "typewriter" && local < to) {
        if (local < from) continue;
        const g = graphemes(text);
        text = g.slice(0, Math.ceil((g.length * (local - from)) / (to - from))).join("");
      } else if (kind === "words") {
        const p = ease("out", (local - from) / 0.22);
        if (p <= 0) continue;
        (alpha = p), (scale = 0.7 + 0.3 * p), (dy = (1 - p) * s.size * 0.2 * k);
      } else if (kind === "karaoke") {
        const on = local >= from && local < to;
        if (on) (fill = s.accent ?? "#ffd23f"), (scale = 1 + Math.min(0.06, (0.12 * s.size * k) / word.w)); // never fills the gap to the next word
        else if (local < from) alpha = 0.92;
      }
      ctx.save();
      ctx.globalAlpha *= alpha;
      const y = top + l.y + lay.ascent, cx = word.x + word.w / 2, cy = y - s.size * 0.32 * k;
      ctx.translate(cx, cy + dy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
      if (s.stroke) {
        ctx.lineWidth = s.stroke * k * 2;
        ctx.strokeStyle = s.strokeColor ?? "#000000";
        ctx.strokeText(text, word.x, y);
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, word.x, y);
      ctx.restore();
    }
}

const ready = new Map<string, Promise<unknown>>();
/** Resolves when every font used by these clips can be drawn. Drawing earlier would silently use a fallback font. */
export async function loadFonts(clips: Iterable<Clip>) {
  const wait: Promise<unknown>[] = [];
  for (const c of clips) {
    if (!c.text) continue;
    const text = c.text.text + " Ag";
    // Only the subsets that hold these characters are fetched, so the key includes the scripts used.
    const key = `${c.text.weight}|${c.text.italic}|${c.text.font}|${[...new Set([...text].map((ch) => ch.codePointAt(0)! >> 7))].sort().join()}`;
    if (!ready.has(key)) ready.set(key, document.fonts.load(fontString(c.text, 20), text).catch(() => {}));
    wait.push(ready.get(key)!);
  }
  await Promise.all(wait);
}
