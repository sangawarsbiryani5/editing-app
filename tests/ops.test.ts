import { describe, expect, it } from "vitest";
import { curveTable, effectiveAdjust, parseCube } from "@/engine/adjust";
import { softClip, timeStretch } from "@/engine/audio";
import { addClip, closeGaps, detachAudio, emptyDoc, findClip, freezeAt, mergeClips, moveClip, moveGroup, removeClips, resizeDoc, setSpeed, splitClip, trimClip } from "@/engine/ops";
import { activeClips } from "@/engine/render";
import { docSchema, type Clip, type Doc } from "@/engine/schema";
import { parseSrt, toSrt } from "@/engine/srt";
import { clipEnd, docDuration, gainAt, keyValue, resolve, sourceTime, timecode } from "@/engine/timing";
import type { AssetInfo } from "@/lib/types";

const clip = (id: string, start: number, duration: number, o: Partial<Clip> = {}): Clip => ({ id, type: "video", name: id, assetId: "a", start, duration, in: 0, x: 960, y: 540, w: 1920, h: 1080, ...o });
const doc = (...clips: Clip[]): Doc => {
  const d = emptyDoc("video", 1920, 1080);
  d.tracks[0].clips = clips;
  return d;
};
const starts = (d: Doc) => d.tracks[0].clips.map((c) => [c.id, c.start]);
const asset = { duration: 10 } as AssetInfo;

describe("cutting", () => {
  it("splits without losing or repeating source time, also at double speed", () => {
    const d = doc(clip("a", 2, 4, { speed: 2, in: 1 })), r = splitClip(d, "a", 3)!;
    const a = findClip(d, "a")!.c;
    expect([a.duration, r.start, r.duration, r.in]).toEqual([1, 3, 3, 3]);
    expect(sourceTime(a, clipEnd(a))).toBeCloseTo(sourceTime(r, r.start));
  });
  it("refuses to split outside a clip or on a locked track", () => {
    const d = doc(clip("a", 0, 4));
    expect(splitClip(d, "a", 0)).toBeNull();
    expect(splitClip(d, "a", 9)).toBeNull();
    d.tracks[0].locked = true;
    expect(splitClip(d, "a", 2)).toBeNull();
  });
  it("keeps keyframed motion continuous across a split", () => {
    const d = doc(clip("a", 0, 4, { keys: { x: [{ t: 0, v: 0, ease: "linear" }, { t: 4, v: 400, ease: "linear" }] } })), r = splitClip(d, "a", 1)!;
    expect(resolve(findClip(d, "a")!.c, 1).x).toBe(100);
    expect(resolve(r, 0).x).toBe(100);
    expect(resolve(r, 3).x).toBe(400);
  });
  it("merges back what a split made, and nothing else", () => {
    const d = doc(clip("a", 0, 4)), r = splitClip(d, "a", 1)!;
    expect(mergeClips(d, ["a", r.id])).toBe("a");
    expect(d.tracks[0].clips).toHaveLength(1);
    expect(findClip(d, "a")!.c.duration).toBe(4);
    expect(mergeClips(doc(clip("a", 0, 2), clip("b", 2, 2)), ["a", "b"])).toBeNull();
  });
});

describe("trimming", () => {
  it("stops at the end of the file and at the next clip", () => {
    const d = doc(clip("a", 0, 4, { in: 2 }), clip("b", 7, 2));
    trimClip(d, "a", "end", 6.5, asset);
    expect(findClip(d, "a")!.c.duration).toBe(6.5);
    trimClip(d, "a", "end", 20, asset);
    expect(findClip(d, "a")!.c.duration).toBe(7);
    const e = doc(clip("a", 0, 4, { in: 8 }));
    trimClip(e, "a", "end", 20, asset);
    expect(findClip(e, "a")!.c.duration).toBe(2);
  });
  it("moves the source in-point with the left edge", () => {
    const d = doc(clip("a", 2, 4, { in: 1 }));
    trimClip(d, "a", "start", 3, asset);
    expect(findClip(d, "a")!.c).toMatchObject({ start: 3, duration: 3, in: 2 });
    trimClip(d, "a", "start", 0, asset); // only 1 s of file exists before the original in-point
    expect(findClip(d, "a")!.c).toMatchObject({ start: 1, duration: 5, in: 0 });
  });
});

describe("arranging", () => {
  it("makes room when a clip lands on another", () => {
    const d = doc(clip("a", 0, 4), clip("b", 4, 4), clip("c", 8, 4));
    moveClip(d, "c", 0.5);
    expect(starts(d)).toEqual([["c", 0], ["a", 4], ["b", 8]]);
  });
  it("never leaves clips overlapping", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const d = doc(...["a", "b", "c", "d", "e"].map((id, i) => clip(id, i * 4, 1 + i * 0.7)));
    for (let i = 0; i < 400; i++) {
      moveClip(d, "abcde"[Math.floor(rnd() * 5)], rnd() * 20);
      const cs = d.tracks[0].clips;
      for (let k = 1; k < cs.length; k++) expect(cs[k].start).toBeGreaterThanOrEqual(clipEnd(cs[k - 1]) - 1e-3);
      expect(cs).toHaveLength(5);
    }
  });
  it("ripple delete closes the hole, plain delete leaves it", () => {
    const a = doc(clip("a", 0, 2), clip("b", 2, 2), clip("c", 4, 2)), b = structuredClone(a);
    removeClips(a, ["b"], true);
    removeClips(b, ["b"]);
    expect(starts(a)).toEqual([["a", 0], ["c", 2]]);
    expect(starts(b)).toEqual([["a", 0], ["c", 4]]);
    closeGaps(b.tracks[0]);
    expect(starts(b)).toEqual([["a", 0], ["c", 2]]);
  });
  it("keeps a group together at the start of the timeline", () => {
    const d = doc(clip("a", 1, 2), clip("b", 4, 2));
    moveGroup(d, ["a", "b"], -5);
    expect(starts(d)).toEqual([["a", 0], ["b", 3]]);
  });
  it("speed changes keep following clips attached", () => {
    const d = doc(clip("a", 0, 4), clip("b", 4, 2));
    setSpeed(d, "a", 2);
    expect(findClip(d, "a")!.c.duration).toBe(2);
    expect(findClip(d, "b")!.c.start).toBe(2);
  });
  it("freeze frame inserts a still and keeps the rest", () => {
    const d = doc(clip("a", 0, 4)), id = freezeAt(d, "a", 1)!;
    expect(d.tracks[0].clips.map((c) => [c.start, c.duration, c.in])).toEqual([[0, 1, 0], [1, 2, 1], [3, 3, 1]]);
    expect(sourceTime(findClip(d, id)!.c, 2.5)).toBe(1);
  });
  it("puts a second overlapping sound on its own track", () => {
    const d = doc();
    for (const id of ["m", "n"]) addClip(d, clip(id, 0, 5, { type: "audio" }));
    expect(d.tracks.filter((t) => t.kind === "audio")).toHaveLength(2);
  });
  it("refits a full-frame clip to a new canvas", () => {
    const d = doc(clip("a", 0, 1));
    resizeDoc(d, 1080, 1920);
    expect(findClip(d, "a")!.c.h).toBe(1920);
    expect(findClip(d, "a")!.c.x).toBe(540);
  });
});

describe("transitions", () => {
  it("shows both clips during the change and one after it", () => {
    const d = doc(clip("a", 0, 2), clip("b", 2, 2, { transIn: { type: "dissolve", duration: 1 } }));
    const mid = activeClips(d, d.tracks[0], 2.5);
    expect(mid.map((x) => [x.clip.id, x.mod.alpha])).toEqual([["a", 1], ["b", 0.5]]);
    expect(activeClips(d, d.tracks[0], 3.2).map((x) => x.clip.id)).toEqual(["b"]);
  });
  it("fades in from nothing without a previous clip", () => {
    const d = doc(clip("a", 1, 2, { transIn: { type: "fade", duration: 1 } }));
    expect(activeClips(d, d.tracks[0], 1)[0].mod.alpha).toBe(0);
    expect(activeClips(d, d.tracks[0], 1.5)[0].mod.alpha).toBe(0.5);
  });
  it("fades out to nothing", () => {
    const d = doc(clip("a", 0, 2, { transOut: { type: "fade", duration: 1 } }));
    expect(activeClips(d, d.tracks[0], 1.5)[0].mod.alpha).toBeCloseTo(0.5);
    expect(activeClips(d, d.tracks[0], 1.98)[0].mod.alpha).toBeLessThan(0.05);
  });
});

describe("sound", () => {
  it("applies fades, mute and ducking", () => {
    const d = doc(clip("v", 5, 5)), m = clip("m", 0, 20, { type: "audio", fadeIn: 2, duck: true, volume: 0.8 });
    addClip(d, m);
    const tr = d.tracks[0], g = (t: number) => gainAt(d, tr, tr.clips[0], t);
    expect(g(1)).toBeCloseTo(0.4);
    expect(g(3)).toBeCloseTo(0.8);
    expect(g(7)).toBeCloseTo(0.8 * 0.22);
    tr.muted = true;
    expect(g(7)).toBe(0);
  });
  it("detaches sound once and silences the video", () => {
    const d = doc(clip("v", 1, 3, { in: 2 }));
    const c = findClip(d, detachAudio(d, "v")!)!.c;
    expect(c).toMatchObject({ type: "audio", start: 1, duration: 3, in: 2 });
    expect(detachAudio(d, "v")).toBeNull();
  });
  it("stretches time but keeps pitch", () => {
    const rate = 48000, x = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
    for (const speed of [0.5, 1.5, 2]) {
      const [y] = timeStretch([x], speed, rate), mid = y.subarray(rate * 0.1, y.length - rate * 0.1);
      expect(y.length / rate).toBeCloseTo(1 / speed, 2);
      let up = 0;
      for (let i = 1; i < mid.length; i++) if (mid[i - 1] < 0 && mid[i] >= 0) up++;
      expect(Math.abs(up / (mid.length / rate) - 440)).toBeLessThan(12);
    }
  });
  it("limits peaks and leaves normal levels alone", () => {
    expect(softClip(0.5)).toBe(0.5);
    expect(softClip(3)).toBeLessThanOrEqual(1);
  });
});

describe("formats", () => {
  it("reads and writes SRT", () => {
    const cues = parseSrt("\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>नमस्कार</i> world\r\n\r\n2\n00:01:00.000 --> 00:01:02.250\nTwo\nlines\n");
    expect(cues).toEqual([{ start: 1.5, end: 3, text: "नमस्कार world" }, { start: 60, end: 62.25, text: "Two\nlines" }]);
    expect(parseSrt(toSrt(cues))).toEqual(cues);
  });
  it("rejects a damaged LUT", () => {
    expect(() => parseCube("LUT_3D_SIZE 2\n0 0 0\n")).toThrow();
    expect(parseCube("LUT_3D_SIZE 2\n" + "0 0.5 1\n".repeat(8)).data).toHaveLength(32);
  });
  it("curves pass through their points without overshoot", () => {
    const t = curveTable([0, 0, 0.5, 0.9, 1, 1]);
    expect(t[128]).toBeCloseTo(0.9, 1);
    for (let i = 1; i < 256; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1] - 1e-6);
  });
  it("adds a filter on top of manual changes", () => {
    expect(effectiveAdjust(clip("a", 0, 1, { adjust: { contrast: 10 }, filter: { id: "noir", amount: 0.5 } }))).toMatchObject({ contrast: 31, mono: 50 });
    expect(effectiveAdjust(clip("a", 0, 1, { adjust: { contrast: 0 } }))).toBeNull();
  });
  it("keyframes ease and hold", () => {
    const k = [{ t: 0, v: 0, ease: "hold" as const }, { t: 1, v: 10, ease: "linear" as const }, { t: 2, v: 20, ease: "linear" as const }];
    expect([keyValue(k, 0.9), keyValue(k, 1.5), keyValue(k, 5)]).toEqual([0, 15, 20]);
  });
  it("documents validate and bad ones do not", () => {
    const d = doc(clip("a", 0, 4));
    expect(docSchema.safeParse(d).success).toBe(true);
    expect(docDuration(d)).toBe(4);
    expect(docSchema.safeParse({ ...d, width: 99999 }).success).toBe(false);
    expect(docSchema.safeParse(doc(clip("a", 0, 4, { x: NaN }))).success).toBe(false);
  });
  it("counts timecode in frames", () => expect(timecode(61.5, 30)).toBe("01:01:15"));
});
