export type Cue = { start: number; end: number; text: string };

const time = (s: string) => {
  const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d{1,3})/.exec(s);
  return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, "0") / 1000 : NaN;
};

/** Reads SRT, and WebVTT too because the cue format is nearly the same. */
export function parseSrt(src: string): Cue[] {
  const out: Cue[] = [];
  for (const block of src.replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.trim().split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->").map(time), text = lines.slice(i + 1).join("\n").replace(/<[^>]+>|\{\\[^}]*\}/g, "").trim();
    if (Number.isFinite(a) && b > a && text) out.push({ start: a, end: b, text });
  }
  return out.sort((x, y) => x.start - y.start);
}

const stamp = (t: number) => {
  const ms = Math.round(t * 1000), p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export const toSrt = (cues: Cue[]) => cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n");
