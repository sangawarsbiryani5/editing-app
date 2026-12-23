import type { Clip } from "./schema";

/** Order matters: it is the index into the shader's uniform array. */
export const ADJ = [
  "exposure", "brightness", "contrast", "saturation", "vibrance", "temperature", "tint", "highlights", "shadows", "fade",
  "hue", "mono", "sepia", "sharpness", "blur", "denoise", "smooth", "vignette", "grain", "glitch", "vhs", "pixelate",
  "perspH", "perspV", "motionBlur", "glow",
  "shR", "shG", "shB", "miR", "miG", "miB", "hiR", "hiG", "hiB",
  "h0", "h1", "h2", "h3", "h4", "h5", "h6", "h7", "s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "l0", "l1", "l2", "l3", "l4", "l5", "l6", "l7",
] as const;
export type AdjKey = (typeof ADJ)[number];
export type Adjust = Partial<Record<AdjKey, number>>;

export const HUES = ["#ff4d4d", "#ff9838", "#ffe14a", "#4fd65f", "#3fd9d3", "#4a86ff", "#9a5bff", "#ff56c8"];

type Control = { key: AdjKey; label: string; min?: number };
export const LIGHT: Control[] = [
  { key: "exposure", label: "Exposure" }, { key: "brightness", label: "Brightness" }, { key: "contrast", label: "Contrast" },
  { key: "highlights", label: "Highlights" }, { key: "shadows", label: "Shadows" }, { key: "fade", label: "Fade", min: 0 },
];
export const COLOR: Control[] = [
  { key: "temperature", label: "Temperature" }, { key: "tint", label: "Tint" }, { key: "saturation", label: "Saturation" },
  { key: "vibrance", label: "Vibrance" }, { key: "hue", label: "Hue" },
];
export const DETAIL: Control[] = [
  { key: "sharpness", label: "Sharpness", min: 0 }, { key: "denoise", label: "Noise reduction", min: 0 }, { key: "smooth", label: "Skin smoothing", min: 0 },
  { key: "blur", label: "Blur", min: 0 }, { key: "vignette", label: "Vignette", min: 0 }, { key: "glow", label: "Glow", min: 0 },
];
export const STYLIZE: Control[] = [
  { key: "grain", label: "Film grain", min: 0 }, { key: "vhs", label: "VHS", min: 0 }, { key: "glitch", label: "Glitch", min: 0 },
  { key: "pixelate", label: "Pixelate", min: 0 }, { key: "motionBlur", label: "Directional blur", min: 0 },
  { key: "mono", label: "Black and white", min: 0 }, { key: "sepia", label: "Sepia", min: 0 },
];
export const PERSPECTIVE: Control[] = [{ key: "perspH", label: "Horizontal" }, { key: "perspV", label: "Vertical" }];

export type Filter = { id: string; name: string; group: string; adjust: Adjust };
export const FILTERS: Filter[] = [
  { id: "teal-orange", name: "Teal & orange", group: "Cinematic", adjust: { contrast: 14, shR: -16, shG: 4, shB: 18, hiR: 14, hiG: 4, hiB: -14, saturation: 6, vignette: 14 } },
  { id: "night-drive", name: "Night drive", group: "Cinematic", adjust: { exposure: -10, contrast: 20, shB: 24, shR: -8, miB: 8, saturation: -8, vignette: 28 } },
  { id: "bleach", name: "Bleach bypass", group: "Cinematic", adjust: { contrast: 34, saturation: -45, sharpness: 18, highlights: 10 } },
  { id: "epic", name: "Epic", group: "Cinematic", adjust: { contrast: 24, shadows: -12, highlights: -14, vibrance: 22, hiR: 8, shB: 10, vignette: 20 } },
  { id: "soft-skin", name: "Soft skin", group: "Portrait", adjust: { smooth: 46, exposure: 6, contrast: -6, temperature: 6, highlights: -8 } },
  { id: "studio", name: "Studio light", group: "Portrait", adjust: { exposure: 10, shadows: 16, contrast: 8, smooth: 22, vibrance: 10 } },
  { id: "golden", name: "Golden hour", group: "Portrait", adjust: { temperature: 30, tint: 6, exposure: 5, highlights: -10, glow: 18, vibrance: 12 } },
  { id: "faded", name: "Faded print", group: "Vintage", adjust: { fade: 34, saturation: -20, temperature: 12, contrast: -8, grain: 20 } },
  { id: "seventies", name: "Seventies", group: "Vintage", adjust: { temperature: 34, fade: 20, saturation: 8, hiR: 12, hiB: -18, grain: 24, vignette: 22 } },
  { id: "polaroid", name: "Instant", group: "Vintage", adjust: { fade: 24, contrast: 10, shB: 14, hiR: 8, hiG: 6, saturation: -6, exposure: 6 } },
  { id: "sepia", name: "Sepia", group: "Vintage", adjust: { sepia: 88, contrast: 8, grain: 14, vignette: 18 } },
  { id: "warm-film", name: "Warm film", group: "Film", adjust: { hiR: 10, hiG: 5, hiB: -8, shG: 5, shB: 6, fade: 10, grain: 18, saturation: -5, contrast: 8 } },
  { id: "cool-film", name: "Cool film", group: "Film", adjust: { shG: 8, shB: 14, miG: 3, hiB: 5, fade: 12, grain: 18, saturation: -10, contrast: 10 } },
  { id: "chrome", name: "Slide film", group: "Film", adjust: { contrast: 26, saturation: 22, vibrance: 10, shadows: -8, sharpness: 12 } },
  { id: "noir", name: "Noir", group: "Black and white", adjust: { mono: 100, contrast: 42, vignette: 34, grain: 16 } },
  { id: "silver", name: "Silver", group: "Black and white", adjust: { mono: 100, contrast: 10, shadows: 14, highlights: -8 } },
  { id: "matte-mono", name: "Matte", group: "Black and white", adjust: { mono: 100, fade: 38, contrast: 4 } },
  { id: "hdr", name: "HDR", group: "HDR", adjust: { shadows: 52, highlights: -44, contrast: 14, vibrance: 28, sharpness: 34 } },
  { id: "hdr-vivid", name: "Vivid", group: "HDR", adjust: { shadows: 26, highlights: -18, saturation: 26, vibrance: 20, contrast: 18, sharpness: 14 } },
  { id: "food", name: "Fresh food", group: "HDR", adjust: { temperature: 12, vibrance: 30, exposure: 8, shadows: 14, contrast: 12, s1: 14, sharpness: 18 } },
  { id: "tape", name: "Home tape", group: "Retro", adjust: { vhs: 60, saturation: 12, fade: 14, grain: 22 } },
  { id: "arcade", name: "Arcade", group: "Retro", adjust: { pixelate: 22, saturation: 32, contrast: 18 } },
  { id: "synth", name: "Synth", group: "Retro", adjust: { shB: 34, shR: 12, hiR: 18, hiG: -16, hiB: 14, contrast: 18, saturation: 18, glow: 22 } },
];
const byId = new Map(FILTERS.map((f) => [f.id, f]));

/** Manual adjustments plus the filter at its strength. Null when nothing changes the picture. */
export function effectiveAdjust(c: Clip): Adjust | null {
  const out: Record<string, number> = { ...c.adjust };
  const preset = c.filter && (c.filter.adjust ?? byId.get(c.filter.id)?.adjust);
  if (preset) for (const [k, v] of Object.entries(preset)) out[k] = (out[k] ?? 0) + (v as number) * c.filter!.amount;
  for (const k in out) if (Math.abs(out[k]) < 0.01) delete out[k];
  return Object.keys(out).length ? (out as Adjust) : null;
}

const IDENTITY = [0, 0, 1, 1];
export const identityCurve = (p: number[]) => p.length === 4 && p.every((v, i) => v === IDENTITY[i]);

/** Monotone cubic through the points, so a curve never overshoots between them. */
export function curveTable(pts: number[], n = 256) {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < pts.length; i += 2) if (!xs.length || pts[i] > xs[xs.length - 1]) xs.push(pts[i]), ys.push(pts[i + 1]);
  const m = xs.length, d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const s = xs.map((_, i) => (i === 0 ? d[0] : i === m - 1 ? d[m - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]))).map((v) => v ?? 0);
  return Float32Array.from({ length: n }, (_, k) => {
    const x = k / (n - 1);
    if (m < 2 || x <= xs[0]) return ys[0] ?? x;
    if (x >= xs[m - 1]) return ys[m - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], u = (x - xs[i]) / h, u2 = u * u, u3 = u2 * u;
    const y = (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h * s[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h * s[i + 1];
    return Math.min(1, Math.max(0, y));
  });
}

export type Lut = { size: number; data: Float32Array };

export function parseCube(text: string): Lut {
  let size = 0;
  const v: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === "#") continue;
    if (/^LUT_1D/i.test(line)) throw new Error("Only 3D LUT files are supported");
    const m = /^LUT_3D_SIZE\s+(\d+)/i.exec(line);
    if (m) size = +m[1];
    else if (/^[-+.\d]/.test(line)) {
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 3) v.push(p[0], p[1], p[2], 1);
    }
  }
  if (size < 2 || size > 65 || v.length !== size ** 3 * 4 || v.some((n) => !Number.isFinite(n))) throw new Error("This LUT file is damaged or incomplete");
  return { size, data: Float32Array.from(v) };
}
