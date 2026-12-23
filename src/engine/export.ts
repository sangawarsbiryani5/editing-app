import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BufferTarget, CanvasSource, canEncodeAudio, canEncodeVideo, Input, MovOutputFormat, Mp3OutputFormat,
  Mp4OutputFormat, Output, StreamTarget, UrlSource, VideoSampleSink, WavOutputFormat, WebMOutputFormat, type AudioCodec, type InputAudioTrack, type InputVideoTrack,
  type StreamTargetChunk, type VideoCodec, type VideoSample,
} from "mediabunny";
import type { AssetInfo } from "@/lib/types";
import type { Lut } from "./adjust";
import { fileUrl, fullUrl, loadImage, loadLut } from "./assets";
import { MIX_RATE, mixRange, soundingClips, type Pcm, type PcmReader } from "./audio";
import { ctx2d, makeCanvas } from "./draw";
import { Compositor, visibleUntil, type Picture, type Sources } from "./render";
import type { Clip, Doc } from "./schema";
import { loadFonts } from "./text";
import { docDuration, sourceTime } from "./timing";

export type VideoFormat = "mp4" | "webm" | "mov" | "gif";
export type ExportOptions = {
  format: VideoFormat | "mp3" | "wav" | "png" | "jpg" | "webp";
  /** Length of the short side in pixels. */
  height?: number;
  fps?: number;
  quality?: "low" | "medium" | "high";
  transparent?: boolean;
  time?: number; // photo or single frame
};
export type Progress = { done: number; stage: string };
export class Cancelled extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
export function outputSize(doc: Doc, short?: number) {
  const k = short ? short / Math.min(doc.width, doc.height) : 1;
  return { width: even(doc.width * k), height: even(doc.height * k), scale: k };
}

const BITS = { low: 0.045, medium: 0.09, high: 0.16 };
export function videoBitrate(w: number, h: number, fps: number, q: NonNullable<ExportOptions["quality"]>) {
  // High frame rates need fewer extra bits than their frame count suggests.
  return Math.round(Math.max(600_000, w * h * 30 * (fps / 30) ** 0.6 * BITS[q]));
}

/** Lets the page breathe. Unlike a timer this keeps full speed in a background tab. */
const breathe = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => (c.port1.close(), r()); c.port2.postMessage(0); });

/** Walks forward through one clip's frames, so each source frame is decoded once. */
class FrameReader {
  private it?: AsyncGenerator<VideoSample, void, unknown>;
  private cur: VideoSample | null = null;
  private next: VideoSample | null = null;
  private last = -1;
  private canvas?: ReturnType<typeof makeCanvas>;
  private drawn: VideoSample | null = null;
  constructor(private track: InputVideoTrack, private offset: number) {}

  async at(t: number): Promise<Picture | null> {
    t += this.offset;
    if (!this.it || t < this.last - 1e-3) {
      this.close();
      this.it = new VideoSampleSink(this.track).samples(Math.max(this.offset, t));
      this.cur = (await this.it.next()).value ?? null;
      this.next = (await this.it.next()).value ?? null;
    }
    this.last = t;
    while (this.next && this.next.timestamp <= t + 1e-3) {
      this.cur?.close();
      this.cur = this.next;
      this.next = (await this.it.next()).value ?? null;
    }
    if (!this.cur) {
      // Past the last frame: hold it.
      this.cur = await new VideoSampleSink(this.track).getSample(t);
      if (!this.cur) return null;
    }
    const w = this.cur.displayWidth, h = this.cur.displayHeight;
    this.canvas ??= makeCanvas(w, h);
    if (this.drawn !== this.cur) {
      const ctx = ctx2d(this.canvas);
      ctx.clearRect(0, 0, w, h);
      this.cur.draw(ctx, 0, 0, w, h);
      this.drawn = this.cur;
    }
    return { image: this.canvas, width: w, height: h };
  }

  close() {
    this.cur?.close();
    this.next?.close();
    this.cur = this.next = this.drawn = null;
    this.it?.return();
    this.it = undefined;
    this.last = -1;
  }
}

type Opened = { input: Input; video: InputVideoTrack | null; audio: InputAudioTrack | null; videoStart: number; audioStart: number };

/** Full-quality sources for export. Everything needed for a frame is loaded before the frame is drawn. */
class ExportSources implements Sources {
  private images = new Map<string, Picture>();
  private luts = new Map<string, Lut>();
  private opened = new Map<string, Promise<Opened>>();
  private readers = new Map<string, FrameReader>();
  private frames = new Map<string, Picture>();
  constructor(private assets: Map<string, AssetInfo>) {}

  image = (id: string) => this.images.get(id) ?? null;
  lut = (id: string) => this.luts.get(id) ?? null;
  video = (c: Clip) => this.frames.get(c.id) ?? null;

  private asset(c: Clip, id = c.assetId!) {
    const a = this.assets.get(id);
    if (!a) throw new Error(`"${c.name}" uses a file that was deleted. Remove or replace it, then export again.`);
    if (a.status !== "ready") throw new Error(`"${a.name}" is still being prepared. Wait a moment, then export again.`);
    return a;
  }

  private open(c: Clip, wantVideo: boolean) {
    const a = this.asset(c), key = `${a.id}|${wantVideo}`;
    let p = this.opened.get(key);
    if (!p) {
      p = (async () => {
        const tries = [fullUrl(a), ...(a.variants.includes("proxy") ? [fileUrl(a, "proxy")] : [])];
        for (const url of tries) {
          const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url) });
          const video = wantVideo ? await input.getPrimaryVideoTrack() : null, audio = wantVideo ? null : await input.getPrimaryAudioTrack();
          const track = video ?? audio;
          // The original may use a codec this browser cannot decode. The editing copy always works.
          if (track && !(await track.canDecode())) { input.dispose(); continue; }
          return { input, video, audio, videoStart: video ? await video.getFirstTimestamp() : 0, audioStart: 0 };
        }
        throw new Error(`This browser cannot decode "${a.name}". Try Chrome or Edge.`);
      })();
      this.opened.set(key, p);
    }
    return p;
  }

  async prepare(doc: Doc) {
    const clips = doc.tracks.filter((t) => !t.hidden).flatMap((t) => t.clips);
    await loadFonts(clips);
    await Promise.all(clips.map(async (c) => {
      if (c.type === "image" && !this.images.has(c.assetId!)) this.images.set(c.assetId!, await loadImage(fullUrl(this.asset(c))));
      if (c.lut && !this.luts.has(c.lut.assetId)) this.luts.set(c.lut.assetId, await loadLut(this.asset(c, c.lut.assetId)));
    }));
  }

  async frame(doc: Doc, t: number) {
    const live = new Set<string>();
    await Promise.all(doc.tracks.flatMap((tr) => (tr.hidden ? [] : tr.clips.map(async (c) => {
      if (c.type !== "video" || t < c.start - 1e-4 || t >= visibleUntil(tr, c)) return;
      live.add(c.id);
      let r = this.readers.get(c.id);
      if (!r) {
        const o = await this.open(c, true);
        if (!o.video) throw new Error(`"${c.name}" has no picture`);
        this.readers.set(c.id, (r = new FrameReader(o.video, Math.max(0, o.videoStart))));
      }
      const end = this.asset(c).duration ?? Infinity, pic = await r.at(Math.min(Math.max(0, sourceTime(c, t)), Math.max(0, end - 0.02)));
      if (pic) this.frames.set(c.id, pic);
    }))));
    for (const [id, r] of this.readers) if (!live.has(id)) r.close(), this.readers.delete(id), this.frames.delete(id);
  }

  readPcm: PcmReader = async (c, from, to) => {
    if (!this.asset(c).hasAudio) return null;
    const { audio } = await this.open(c, false);
    if (!audio) return null;
    const rate = audio.sampleRate, n = Math.max(1, Math.round((to - from) * rate)), channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, () => new Float32Array(n));
    for await (const { buffer, timestamp } of new AudioBufferSink(audio).buffers(from, to)) {
      const at = Math.round((timestamp - from) * rate);
      channels.forEach((out, ch) => {
        const d = buffer.getChannelData(ch), skip = Math.max(0, -at), len = Math.min(d.length - skip, n - Math.max(0, at));
        if (len > 0) out.set(d.subarray(skip, skip + len), Math.max(0, at));
      });
    }
    return { channels, rate };
  };

  dispose() {
    for (const r of this.readers.values()) r.close();
    for (const p of this.opened.values()) p.then((o) => o.input.dispose(), () => {});
  }
}

export const MIME: Record<string, string> = {
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", gif: "image/gif", mp3: "audio/mpeg", wav: "audio/wav", png: "image/png", jpg: "image/jpeg", webp: "image/webp",
};

async function pickVideoCodec(format: "mp4" | "mov" | "webm", width: number, height: number, bitrate: number): Promise<VideoCodec> {
  const list: VideoCodec[] = format === "webm" ? ["vp9", "vp8"] : ["avc"];
  for (const codec of list) if (await canEncodeVideo(codec, { width, height, bitrate })) return codec;
  throw new Error(format === "webm" ? "This browser cannot make WebM video. Try MP4." : `This browser cannot make ${format.toUpperCase()} video at ${width} × ${height}. Try a smaller size, or open the project in Chrome or Edge.`);
}

async function pickAudioCodec(format: string): Promise<AudioCodec> {
  if (format === "wav") return "pcm-s16";
  if (format === "webm") return "opus";
  if (format === "mp3") {
    if (!(await canEncodeAudio("mp3"))) (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
    return "mp3";
  }
  // Firefox and Chrome on Linux ship no AAC encoder, so a WebAssembly one steps in there.
  if (!(await canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  return "aac";
}

export async function exportStill(doc: Doc, assets: Map<string, AssetInfo>, o: ExportOptions): Promise<Blob> {
  const src = new ExportSources(assets), comp = new Compositor();
  try {
    const k = o.height ? o.height / Math.min(doc.width, doc.height) : 1, w = Math.round(doc.width * k), h = Math.round(doc.height * k), t = o.time ?? 0;
    const d: Doc = o.transparent && o.format !== "jpg" ? { ...doc, background: { type: "none" } } : o.format === "jpg" && doc.background.type === "none" ? { ...doc, background: { type: "solid", color: "#ffffff" } } : doc;
    await src.prepare(d);
    await src.frame(d, t);
    const canvas = document.createElement("canvas");
    (canvas.width = w), (canvas.height = h);
    comp.render(ctx2d(canvas), d, t, src, k);
    if (comp.fxError) throw new Error(comp.fxError);
    const q = { low: 0.6, medium: 0.82, high: 0.95 }[o.quality ?? "high"];
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, MIME[o.format], q));
    if (!blob || blob.type !== MIME[o.format]) throw new Error(`This browser cannot save ${o.format.toUpperCase()} pictures. Try PNG.`);
    return blob;
  } finally {
    src.dispose();
    comp.dispose();
  }
}

export async function exportTimeline(doc: Doc, assets: Map<string, AssetInfo>, o: ExportOptions, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<Blob> {
  const duration = docDuration(doc);
  if (!duration) throw new Error("The timeline is empty. Add a clip first.");
  const check = () => { if (signal.aborted) throw new Cancelled("Export cancelled"); };
  const src = new ExportSources(assets), comp = new Compositor(), stretched = new Map<string, Promise<Pcm | null>>();
  const file = await openSink(MIME[o.format]);
  let output: Output | undefined;
  try {
    onProgress({ done: 0, stage: "Loading media" });
    if (o.format === "gif") return await exportGif(doc, o, src, comp, duration, onProgress, check);
    const audioOnly = o.format === "mp3" || o.format === "wav";
    const sound = soundingClips(doc).some(({ clip }) => assets.get(clip.assetId ?? "")?.hasAudio);
    if (audioOnly && !sound) throw new Error("This project has no sound to export");
    const fmt = { mp4: () => new Mp4OutputFormat({ fastStart: file.stream ? false : "in-memory" }), mov: () => new MovOutputFormat({ fastStart: file.stream ? false : "in-memory" }), webm: () => new WebMOutputFormat(), mp3: () => new Mp3OutputFormat(), wav: () => new WavOutputFormat() }[o.format as "mp4"]();
    output = new Output({ format: fmt, target: file.stream ? new StreamTarget(file.stream, { chunked: true }) : file.buffer! });

    const fps = o.fps ?? doc.fps, { width, height, scale } = outputSize(doc, o.height), canvas = makeCanvas(width, height), ctx = ctx2d(canvas, { alpha: false });
    let video: CanvasSource | undefined, audio: AudioBufferSource | undefined;
    if (!audioOnly) {
      const bitrate = videoBitrate(width, height, fps, o.quality ?? "high"), codec = await pickVideoCodec(o.format as "mp4", width, height, bitrate);
      video = new CanvasSource(canvas as HTMLCanvasElement, { codec, bitrate, keyFrameInterval: 2, latencyMode: "quality" });
      output.addVideoTrack(video, { frameRate: fps });
      await src.prepare(doc);
    }
    if (sound) {
      audio = new AudioBufferSource({ codec: await pickAudioCodec(o.format), ...(o.format === "wav" ? {} : { bitrate: o.quality === "low" ? 128_000 : 192_000 }) });
      output.addAudioTrack(audio);
    }
    await output.start();
    check();

    const frames = Math.max(1, Math.round(duration * fps)), CHUNK = 5;
    let mixed = 0;
    const mixTo = async (t: number) => {
      while (audio && mixed < duration - 1e-6 && mixed < t) {
        const to = Math.min(duration, mixed + CHUNK);
        await audio.add(await mixRange(doc, mixed, to, src.readPcm, stretched));
        mixed = to;
        check();
      }
    };
    if (video) {
      let tick = performance.now();
      for (let i = 0; i < frames; i++) {
        check();
        const t = i / fps;
        await mixTo(t + 0.5);
        await src.frame(doc, t);
        comp.render(ctx, doc, t, src, scale);
        if (comp.fxError) throw new Error(comp.fxError);
        await video.add(t, 1 / fps);
        if (performance.now() - tick > 60) {
          onProgress({ done: (i + 1) / frames, stage: "Rendering" });
          await breathe();
          tick = performance.now();
        }
      }
    }
    while (audio && mixed < duration - 1e-6) {
      await mixTo(mixed + 0.001);
      if (!video) onProgress({ done: mixed / duration, stage: "Mixing sound" }), await breathe();
    }
    onProgress({ done: 1, stage: "Finishing file" });
    await output.finalize();
    return await file.result();
  } catch (e) {
    if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    await file.discard();
    throw e;
  } finally {
    src.dispose();
    comp.dispose();
  }
}

/** Writes to the browser's private disk area when it exists, so a long 4K export does not have to fit in memory. */
async function openSink(mime: string) {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true });
    for await (const [name, h] of (dir as any).entries()) if (h.kind === "file" && Date.now() - (await h.getFile()).lastModified > 6 * 3600_000) await dir.removeEntry(name).catch(() => {});
    const name = `${Date.now()}-${Math.random().toString(36).slice(2)}`, handle = await dir.getFileHandle(name, { create: true }), w = await handle.createWritable();
    let open = true;
    const stream = new WritableStream<StreamTargetChunk>({
      write: (c) => w.write({ type: "write", data: c.data as Uint8Array<ArrayBuffer>, position: c.position }),
      close: () => ((open = false), w.close()),
      abort: () => ((open = false), w.abort()),
    });
    return {
      stream, buffer: null as BufferTarget | null,
      result: async () => (await handle.getFile()).slice(0, undefined, mime),
      discard: async () => { if (open) await w.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}); },
    };
  } catch {
    const buffer = new BufferTarget();
    return { stream: null, buffer, result: async () => new Blob([buffer.buffer!], { type: mime }), discard: async () => {} };
  }
}

async function exportGif(doc: Doc, o: ExportOptions, src: ExportSources, comp: Compositor, duration: number, onProgress: (p: Progress) => void, check: () => void) {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
  if (duration > 60) throw new Error("GIFs can be up to 60 seconds long. Shorten the project or export MP4.");
  // GIF timing works in hundredths of a second.
  const fps = Math.min(o.fps ?? 15, 25), { width, height, scale } = outputSize(doc, Math.min(o.height ?? 480, 720)), canvas = makeCanvas(width, height), ctx = ctx2d(canvas, { willReadFrequently: true }), gif = GIFEncoder();
  await src.prepare(doc);
  const frames = Math.max(1, Math.round(duration * fps));
  for (let i = 0, shown = 0; i < frames; i++) {
    check();
    await src.frame(doc, i / fps);
    comp.render(ctx, doc, i / fps, src, scale);
    const { data } = ctx.getImageData(0, 0, width, height), palette = quantize(data, 256), until = Math.round(((i + 1) * 100) / fps);
    gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: (until - shown) * 10 });
    shown = until;
    onProgress({ done: (i + 1) / frames, stage: "Rendering" });
    await breathe();
  }
  gif.finish();
  return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: "image/gif" });
}
