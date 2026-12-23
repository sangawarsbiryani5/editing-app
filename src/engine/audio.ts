import type { Clip, Doc, Track } from "./schema";
import { canSound, clipEnd, gainAt, speedOf } from "./timing";

export const EQ_BANDS = [{ type: "lowshelf", freq: 180 }, { type: "peaking", freq: 1200 }, { type: "highshelf", freq: 5000 }] as const;

export function eqChain(ctx: BaseAudioContext, c: Clip) {
  return EQ_BANDS.map((b, i) => {
    const n = ctx.createBiquadFilter();
    (n.type = b.type), (n.frequency.value = b.freq), (n.Q.value = 0.8), (n.gain.value = c.eq?.[i] ?? 0);
    return n;
  });
}

/**
 * Changes speed without changing pitch (WSOLA): overlapping slices of the input are laid out at a new
 * spacing, each nudged to the offset where it lines up best with what is already there.
 */
export function timeStretch(input: Float32Array[], speed: number, rate: number): Float32Array[] {
  const N = input[0].length, win = Math.round(rate * 0.06), hop = win >> 1, seek = Math.round(rate * 0.012), outLen = Math.max(1, Math.floor(N / speed));
  const out = input.map(() => new Float32Array(outLen + win));
  const mono = input[0];
  let prev = 0;
  for (let o = 0; o < outLen; o += hop) {
    const ideal = Math.round(o * speed);
    let at = ideal;
    if (o > 0) {
      const want = prev + hop;
      let best = -Infinity;
      for (let d = -seek; d <= seek; d += 4) {
        const p = ideal + d;
        if (p < 0 || p + hop >= N || want + hop >= N) continue;
        let corr = 0, e = 1e-6;
        for (let i = 0; i < hop; i += 6) (corr += mono[want + i] * mono[p + i]), (e += mono[p + i] ** 2);
        const score = corr / Math.sqrt(e);
        if (score > best) (best = score), (at = p);
      }
    }
    for (let ch = 0; ch < input.length; ch++)
      for (let i = 0; i < win && at + i < N; i++) {
        const g = o === 0 && i < hop ? 1 : 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win);
        if (at + i >= 0) out[ch][o + i] += input[ch][at + i] * g;
      }
    prev = at;
  }
  return out.map((c) => c.subarray(0, outLen) as Float32Array);
}

export const soundingClips = (doc: Doc) => doc.tracks.flatMap((tr) => (tr.muted ? [] : tr.clips.filter(canSound).map((clip) => ({ tr, clip }))));

export type Pcm = { channels: Float32Array[]; rate: number };
/** Returns decoded sound for a range of a source file, or null when it has none. */
export type PcmReader = (clip: Clip, from: number, to: number) => Promise<Pcm | null>;

export const MIX_RATE = 48000;
const PREROLL = 0.25;

/** Mixes [from, to) of the timeline. Work happens in pieces, so an hour-long project never sits in memory at once. */
export async function mixRange(doc: Doc, from: number, to: number, read: PcmReader, stretched: Map<string, Promise<Pcm | null>>): Promise<AudioBuffer> {
  const t0 = Math.max(0, from - PREROLL), ctx = new OfflineAudioContext(2, Math.max(1, Math.round((to - t0) * MIX_RATE)), MIX_RATE);
  await Promise.all(soundingClips(doc).map(async ({ tr, clip }) => {
    const a = Math.max(t0, clip.start), b = Math.min(to, clipEnd(clip));
    if (b - a <= 0.0005) {
      if (clipEnd(clip) <= from) stretched.delete(clip.id);
      return;
    }
    const speed = speedOf(clip), src0 = clip.in ?? 0;
    let pcm: Pcm | null, offset = 0;
    if (speed === 1) pcm = await read(clip, src0 + a - clip.start, src0 + b - clip.start);
    else {
      let whole = stretched.get(clip.id);
      if (!whole) {
        whole = read(clip, src0, src0 + clip.duration * speed).then((p) => p && { rate: p.rate, channels: timeStretch(p.channels, speed, p.rate) });
        stretched.set(clip.id, whole);
      }
      pcm = await whole;
      offset = a - clip.start;
    }
    if (!pcm || !pcm.channels[0]?.length) return;
    const buf = ctx.createBuffer(pcm.channels.length, pcm.channels[0].length, pcm.rate);
    pcm.channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    const node = ctx.createBufferSource(), gain = ctx.createGain();
    node.buffer = buf;
    scheduleGain(gain.gain, doc, tr, clip, a, b, a - t0);
    const chain = clip.eq?.some(Boolean) ? [...eqChain(ctx, clip), gain] : [gain];
    let at: AudioNode = node;
    for (const n of chain) at = at.connect(n);
    at.connect(ctx.destination);
    node.start(a - t0, offset, b - a);
  }));
  const full = await ctx.startRendering(), skip = Math.round((from - t0) * MIX_RATE);
  const out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, full.length - skip), sampleRate: MIX_RATE });
  for (let ch = 0; ch < 2; ch++) {
    const d = full.getChannelData(ch).subarray(skip), o = out.getChannelData(ch);
    // Several loud clips can add up past full scale. This bends the peaks instead of cutting them.
    for (let i = 0; i < o.length; i++) o[i] = softClip(d[i]);
  }
  return out;
}

export const softClip = (x: number) => (Math.abs(x) < 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((Math.abs(x) - 0.85) / 0.15)));

function scheduleGain(param: AudioParam, doc: Doc, tr: Track, c: Clip, a: number, b: number, at: number) {
  const steady = !c.fadeIn && !c.fadeOut && !c.duck && !c.keys?.volume?.length;
  param.setValueAtTime(gainAt(doc, tr, c, a), at);
  if (steady) return;
  for (let t = a; t < b; t += 0.02) param.linearRampToValueAtTime(gainAt(doc, tr, c, Math.min(b, t + 0.02)), at + Math.min(b, t + 0.02) - a);
}
