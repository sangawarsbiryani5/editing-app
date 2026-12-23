import type { AssetInfo } from "@/lib/types";
import type { Lut } from "./adjust";
import { editUrl, loadImage, loadLut } from "./assets";
import { eqChain, soundingClips } from "./audio";
import { Compositor, visibleUntil, type Picture, type Sources } from "./render";
import type { Clip, Doc, Track } from "./schema";
import { loadFonts } from "./text";
import { canSound, clipEnd, docDuration, gainAt, sourceTime, speedOf } from "./timing";

type Media = { el: HTMLVideoElement | HTMLAudioElement; url: string; gain?: GainNode; eq?: BiquadFilterNode[]; usedAt: number };

const PRELOAD = 1.5; // seconds before a clip starts that its file is opened

/** Plays a document in real time. Media elements follow one clock, so tracks cannot drift apart. */
export class Player implements Sources {
  time = 0;
  playing = false;
  onTime?: (t: number) => void;
  onState?: (playing: boolean) => void;
  onError?: (m: string) => void;
  private doc!: Doc;
  private assets = new Map<string, AssetInfo>();
  private media = new Map<string, Media>();
  private images = new Map<string, Picture | "loading" | "failed">();
  private luts = new Map<string, Lut | "loading" | "failed">();
  private comp = new Compositor();
  private canvas?: HTMLCanvasElement;
  private audio?: AudioContext;
  private raf = 0;
  private dirty = false;
  private anchor = 0;
  private from = 0;
  private scale = 1;
  private skip?: string;
  private dead = false;

  attach(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas ?? undefined;
    this.redraw();
  }

  setScale(s: number) {
    this.scale = s;
    this.redraw();
  }

  /** Hides one clip while its text is typed on top of the canvas. */
  setSkip(id?: string) {
    this.skip = id;
    this.redraw();
  }

  setDoc(doc: Doc, assets: Map<string, AssetInfo>) {
    const before = this.doc;
    this.doc = doc;
    this.assets = assets;
    if (before !== doc) loadFonts(doc.tracks.flatMap((t) => t.clips)).then(() => this.redraw());
    const live = new Set(doc.tracks.flatMap((t) => t.clips.map((c) => c.id)));
    for (const [id, m] of this.media) if (!live.has(id)) this.drop(id, m);
    if (this.playing) this.sync(true);
    else this.syncPaused();
    this.redraw();
  }

  private drop(id: string, m: Media) {
    m.el.pause();
    m.el.removeAttribute("src");
    m.el.load();
    m.gain?.disconnect();
    this.media.delete(id);
  }

  /* ---- Sources ---- */

  image(id: string): Picture | null {
    const hit = this.images.get(id);
    if (typeof hit === "object") return hit;
    const a = this.assets.get(id);
    if (!hit && a && a.status === "ready") {
      this.images.set(id, "loading");
      loadImage(editUrl(a)).then((p) => this.images.set(id, p), () => this.images.set(id, "failed")).then(() => this.redraw());
    }
    return null;
  }

  lut(id: string): Lut | null {
    const hit = this.luts.get(id);
    if (typeof hit === "object") return hit;
    const a = this.assets.get(id);
    if (!hit && a) {
      this.luts.set(id, "loading");
      loadLut(a).then((l) => this.luts.set(id, l), (e) => (this.luts.set(id, "failed"), this.onError?.(e.message))).then(() => this.redraw());
    }
    return null;
  }

  video(c: Clip): Picture | null {
    const el = this.media.get(c.id)?.el;
    if (!(el instanceof HTMLVideoElement) || el.readyState < 2) return null;
    return { image: el, width: el.videoWidth, height: el.videoHeight };
  }

  /* ---- Media elements ---- */

  private open(c: Clip): Media | null {
    const a = c.assetId ? this.assets.get(c.assetId) : undefined;
    if (!a || a.status !== "ready") return null;
    let m = this.media.get(c.id);
    const url = editUrl(a);
    if (m && m.url !== url) this.drop(c.id, m), (m = undefined);
    if (!m) {
      const el = document.createElement(c.type === "video" ? "video" : "audio");
      el.crossOrigin = "anonymous";
      el.preload = "auto";
      el.preservesPitch = true;
      if (el instanceof HTMLVideoElement) {
        el.playsInline = true;
        el.addEventListener("seeked", () => this.redraw());
        el.addEventListener("loadeddata", () => this.redraw());
      }
      el.src = url;
      m = { el, url, usedAt: 0 };
      this.media.set(c.id, m);
    }
    if (this.audio && !m.gain && a.hasAudio) {
      const src = this.audio.createMediaElementSource(m.el);
      m.eq = eqChain(this.audio, c);
      m.gain = this.audio.createGain();
      let at: AudioNode = src;
      for (const n of [...m.eq, m.gain]) at = at.connect(n);
      at.connect(this.audio.destination);
    }
    m.usedAt = performance.now();
    return m;
  }

  private target(c: Clip, t: number, m: Media) {
    const s = Math.max(0, sourceTime(c, t));
    return Number.isFinite(m.el.duration) ? Math.min(s, Math.max(0, m.el.duration - 0.04)) : s;
  }

  private *near(t: number, ahead: number): Generator<{ tr: Track; c: Clip; on: boolean }> {
    for (const tr of this.doc.tracks)
      for (const c of tr.clips) {
        if (c.type !== "video" && c.type !== "audio") continue;
        const end = c.type === "video" ? visibleUntil(tr, c) : clipEnd(c);
        if (t < end && t >= c.start - ahead) yield { tr, c, on: t >= c.start };
      }
  }

  private sync(hard = false) {
    const t = this.time, live = new Set<string>();
    for (const { tr, c, on } of this.near(t, PRELOAD)) {
      const m = this.open(c);
      if (!m) continue;
      live.add(c.id);
      const el = m.el, sp = speedOf(c), want = this.target(c, on ? t : c.start, m);
      const g = on ? gainAt(this.doc, tr, c, t) : 0;
      if (m.gain && this.audio) m.gain.gain.setTargetAtTime(g, this.audio.currentTime, 0.012);
      c.eq && m.eq?.forEach((n, i) => (n.gain.value = c.eq![i]));
      if (!on || sp === 0) {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.03 && !el.seeking) el.currentTime = want;
        continue;
      }
      const off = el.currentTime - want;
      if ((Math.abs(off) > (hard ? 0.06 : 0.18 * Math.max(1, sp))) && !el.seeking) el.currentTime = want;
      // Small errors are closed by running slightly fast or slow, which is not audible.
      const rate = Math.min(16, Math.max(0.0625, sp * (Math.abs(off) > 0.03 ? 1 - Math.sign(off) * 0.03 : 1)));
      if (el.playbackRate !== rate) el.playbackRate = rate;
      if (el.paused && want < (el.duration || Infinity) - 0.05) el.play().catch(() => {});
    }
    for (const [id, m] of this.media) {
      if (live.has(id)) continue;
      if (!m.el.paused) m.el.pause();
      m.gain?.gain.setValueAtTime(0, 0);
      if (this.media.size > 12 && performance.now() - m.usedAt > 5000) this.drop(id, m);
    }
  }

  private syncPaused() {
    if (!this.doc) return;
    for (const { c, on } of this.near(this.time, 0.2)) {
      const m = this.open(c);
      if (!m) continue;
      if (!m.el.paused) m.el.pause();
      if (!on || c.type === "audio") continue;
      const want = this.target(c, this.time, m);
      if (Math.abs(m.el.currentTime - want) > 0.004) m.el.currentTime = want + 0.001;
    }
    for (const m of this.media.values()) if (!m.el.paused) m.el.pause();
  }

  /* ---- Transport ---- */

  private now() {
    return this.audio?.state === "running" ? this.audio.currentTime : performance.now() / 1000;
  }

  async play() {
    if (this.playing || !this.doc || this.dead) return;
    const end = docDuration(this.doc);
    if (!end) return;
    this.audio ??= new AudioContext({ latencyHint: "interactive" });
    if (this.audio.state !== "running") await Promise.race([this.audio.resume(), new Promise((r) => setTimeout(r, 400))]);
    if (this.time >= end - 0.02) this.time = 0;
    this.playing = true;
    this.sync(true);
    // Give the first frames a moment to arrive so playback starts smoothly.
    const waiting = [...this.near(this.time, 0)].map(({ c }) => this.media.get(c.id)?.el).filter((e) => e && e.readyState < 3);
    if (waiting.length) await Promise.race([Promise.all(waiting.map((e) => new Promise((r) => e!.addEventListener("canplay", r, { once: true })))), new Promise((r) => setTimeout(r, 1500))]);
    if (!this.playing) return;
    this.from = this.time;
    this.anchor = this.now();
    this.onState?.(true);
    this.redraw();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.syncPaused();
    this.onState?.(false);
    this.redraw();
  }

  seek(t: number) {
    this.time = Math.max(0, t);
    this.from = this.time;
    this.anchor = this.now();
    if (this.playing) this.sync(true);
    else this.syncPaused();
    this.onTime?.(this.time);
    this.redraw();
  }

  redraw() {
    this.dirty = true;
    if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    this.raf = 0;
    if (!this.doc || this.dead) return;
    if (this.playing) {
      const end = docDuration(this.doc);
      this.time = this.from + this.now() - this.anchor;
      if (this.time >= end) {
        this.time = end;
        this.pause();
      } else this.sync();
      this.onTime?.(this.time);
    }
    if (this.canvas && (this.dirty || this.playing)) {
      this.dirty = false;
      this.draw(this.canvas, this.scale);
    }
    if (this.playing) this.raf ||= requestAnimationFrame(this.tick);
  };

  private draw(canvas: HTMLCanvasElement, scale: number, at?: number) {
    const w = Math.max(1, Math.round(this.doc.width * scale)), h = Math.max(1, Math.round(this.doc.height * scale));
    if (canvas.width !== w || canvas.height !== h) (canvas.width = w), (canvas.height = h);
    // At the very end of the timeline the last frame stays on screen.
    const end = docDuration(this.doc), t = at !== undefined ? at : end > 0 && this.time >= end ? Math.max(0, end - 0.5 / this.doc.fps) : this.time;
    this.comp.render(canvas.getContext("2d")!, this.doc, t, this, scale, this.skip);
    if (this.comp.fxError) this.onError?.(this.comp.fxError), (this.comp.fxError = null);
  }

  /** A small JPEG of the current picture, for project cards. */
  async snapshot(max = 640): Promise<Blob | null> {
    if (!this.doc) return null;
    const c = document.createElement("canvas");
    // Titles are rarely on screen at zero, so an untouched playhead uses a later moment when no video has to be seeked for it.
    const later = docDuration(this.doc) * 0.5, moving = this.doc.tracks.some((t) => t.clips.some((v) => v.type === "video"));
    this.draw(c, Math.min(1, max / Math.max(this.doc.width, this.doc.height)), this.time < 0.05 && !moving && this.doc.kind === "video" ? later : undefined);
    return new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
  }

  get hasSound() {
    return soundingClips(this.doc).some(({ clip }) => canSound(clip));
  }

  destroy() {
    this.dead = true;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const [id, m] of [...this.media]) this.drop(id, m);
    this.audio?.close();
    this.comp.dispose();
  }
}
