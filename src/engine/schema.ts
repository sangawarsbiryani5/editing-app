import { z } from "zod";

/**
 * The project document. One format serves both editors: a photo is a document whose
 * tracks each hold a single clip, so layers, effects and history share one code path.
 * Lengths are canvas pixels, times are seconds, angles are degrees.
 */

const num = z.number();
const unit = num.min(0).max(1);
const color = z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i, "must be a hex colour");
const id = z.string().min(1).max(40);
const time = num.min(0).max(6 * 3600);

export const fillSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("solid"), color }),
  z.object({ type: z.enum(["linear", "radial"]), angle: num, from: color, to: color }),
]);

const strokeSchema = z.object({
  pts: z.array(num).max(40000), // x0,y0,x1,y1… as fractions of the layer box
  size: num.min(0).max(4000),
  color,
  erase: z.boolean().optional(),
  soft: unit.optional(),
});

export const EASES = ["linear", "in", "out", "in-out", "hold"] as const;
const keySchema = z.object({ t: time, v: num, ease: z.enum(EASES) });

export const TRANSITIONS = ["dissolve", "fade", "slide-left", "slide-right", "slide-up", "slide-down", "push", "wipe-right", "wipe-down", "iris", "zoom", "spin", "blur", "glitch"] as const;
export const TEXT_ANIMS = ["none", "fade", "rise", "drop", "pop", "blur", "typewriter", "words", "karaoke"] as const;
export const SHAPES = ["rect", "ellipse", "triangle", "diamond", "pentagon", "hexagon", "star", "burst", "heart", "arrow", "line", "bubble", "ring", "frame"] as const;
export const MASKS = ["none", "circle", "rounded", "diamond", "heart", "star", "hexagon"] as const;
export const BLENDS = ["source-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"] as const;

const transition = z.object({ type: z.enum(TRANSITIONS), duration: num.min(0.05).max(10) });

const textSchema = z.object({
  text: z.string().max(5000),
  font: z.string().max(60),
  size: num.min(1).max(4000),
  weight: num.min(100).max(900),
  italic: z.boolean().optional(),
  upper: z.boolean().optional(),
  color,
  gradient: color.optional(),
  align: z.enum(["left", "center", "right"]),
  lineHeight: num.min(0.5).max(4),
  spacing: num.min(-100).max(400),
  stroke: num.min(0).max(200).optional(),
  strokeColor: color.optional(),
  bg: color.optional(),
  bgPad: num.min(0).max(400).optional(),
  bgRadius: num.min(0).max(400).optional(),
  accent: color.optional(), // the spoken word in word-by-word captions
});

export const clipSchema = z.object({
  id,
  type: z.enum(["video", "image", "audio", "text", "shape", "sticker", "draw"]),
  name: z.string().max(255),
  assetId: z.string().max(40).optional(),

  start: time,
  duration: num.min(0.01).max(6 * 3600),
  in: time.optional(),
  speed: num.min(0.1).max(16).optional(),
  freeze: z.boolean().optional(),

  x: num, y: num,
  w: num.min(1).max(40000), h: num.min(1).max(40000),
  rotation: num.optional(),
  flipH: z.boolean().optional(), flipV: z.boolean().optional(),
  opacity: unit.optional(),
  blend: z.enum(BLENDS).optional(),
  crop: z.object({ l: unit, t: unit, r: unit, b: unit }).optional(),
  mask: z.enum(MASKS).optional(),
  radius: num.min(0).max(5000).optional(),
  border: z.object({ width: num.min(0).max(2000), color }).optional(),
  shadow: z.object({ x: num, y: num, blur: num.min(0).max(1000), color }).optional(),

  adjust: z.record(z.string().max(24), num).optional(),
  filter: z.object({ id: z.string().max(40), amount: unit, adjust: z.record(z.string().max(24), num).optional() }).optional(),
  curves: z.object({ rgb: z.array(num).max(40), r: z.array(num).max(40), g: z.array(num).max(40), b: z.array(num).max(40) }).optional(),
  chroma: z.object({ color, tolerance: unit, soft: unit }).optional(),
  lut: z.object({ assetId: z.string().max(40), amount: unit }).optional(),
  spots: z.array(z.object({ kind: z.enum(["heal", "redeye", "whiten"]), x: num, y: num, r: num, sx: num.optional(), sy: num.optional() })).max(2000).optional(),
  eraser: z.array(strokeSchema).max(2000).optional(),

  volume: num.min(0).max(4).optional(),
  muted: z.boolean().optional(),
  fadeIn: time.optional(), fadeOut: time.optional(),
  eq: z.tuple([num, num, num]).optional(), // low, mid, high in dB
  duck: z.boolean().optional(),

  transIn: transition.optional(),
  transOut: transition.optional(),
  anim: z.object({ in: z.enum(TEXT_ANIMS), out: z.enum(TEXT_ANIMS), duration: num.min(0.05).max(10) }).optional(),
  keys: z.record(z.string().max(30), z.array(keySchema).max(2000)).optional(),

  text: textSchema.optional(),
  caption: z.boolean().optional(),
  shape: z.object({ kind: z.enum(SHAPES), fill: fillSchema, stroke: color.optional(), strokeWidth: num.min(0).max(2000).optional(), radius: num.min(0).max(5000).optional() }).optional(),
  sticker: z.object({ icon: z.string().max(40), color, weight: num.min(0.25).max(6).optional() }).optional(),
  strokes: z.array(strokeSchema).max(5000).optional(),
});

export const trackSchema = z.object({
  id,
  kind: z.enum(["visual", "text", "audio"]),
  name: z.string().max(80),
  hidden: z.boolean().optional(),
  muted: z.boolean().optional(),
  locked: z.boolean().optional(),
  clips: z.array(clipSchema).max(5000),
});

export const docSchema = z.object({
  v: z.literal(1),
  kind: z.enum(["video", "photo"]),
  width: num.int().min(16).max(8192),
  height: num.int().min(16).max(8192),
  fps: num.min(1).max(120),
  background: fillSchema,
  tracks: z.array(trackSchema).max(200), // bottom to top
});

export type Doc = z.infer<typeof docSchema>;
export type Track = z.infer<typeof trackSchema>;
export type Clip = z.infer<typeof clipSchema>;
export type TextStyle = z.infer<typeof textSchema>;
export type Fill = z.infer<typeof fillSchema>;
export type Stroke = z.infer<typeof strokeSchema>;
export type Key = z.infer<typeof keySchema>;
export type TransitionType = (typeof TRANSITIONS)[number];
export type ShapeKind = (typeof SHAPES)[number];
