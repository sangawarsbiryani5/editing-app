import { spawn } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

/** An upload can claim to be .mp4 while holding a playlist that points at other files or hosts. These options make FFmpeg refuse it. */
const SAFE_INPUT = ["-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mp3,wav,aac,ogg,flac"];

function run(bin: string, args: string[], onStdout?: (b: Buffer) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), 2 * 3600_000);
    p.stdout.on("data", (b: Buffer) => (onStdout ? onStdout(b) : (out += b)));
    p.stderr.on("data", (b: Buffer) => (err = (err + b).slice(-4000)));
    p.on("error", (e) => (clearTimeout(timer), reject(e)));
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${bin} stopped with code ${code}: ${err.trim().split("\n").slice(-4).join(" | ")}`));
    });
  });
}

const ffmpeg = (args: string[], onStdout?: (b: Buffer) => void) => run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], onStdout);
const input = (f: string) => [...SAFE_INPUT, "-i", f];

const X264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
const EVEN = "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1";

export type Probe = { duration: number; width: number | null; height: number | null; fps: number | null; hasVideo: boolean; hasAudio: boolean; webSafe: boolean };

/** The file itself is the problem, so trying again cannot help. */
export class Unreadable extends Error {}
const unreadable = (e: Error) => { throw new Unreadable(e.message); };

export async function probe(file: string): Promise<Probe> {
  const j = JSON.parse(await run("ffprobe", ["-v", "error", ...SAFE_INPUT, "-show_format", "-show_streams", "-of", "json", file]).catch(unreadable));
  const v = j.streams.find((s: any) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const a = j.streams.find((s: any) => s.codec_type === "audio");
  if (!v && !a) throw new Unreadable("no video or audio found");
  const rot = Math.abs(v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  const [n, d] = (v?.avg_frame_rate ?? "0/1").split("/").map(Number);
  const videoOk = !v || (["h264", "vp8", "vp9", "av1"].includes(v.codec_name) && ["yuv420p", "yuvj420p", "yuva420p"].includes(v.pix_fmt));
  const audioOk = !a || /^(aac|mp3|opus|vorbis|flac|pcm_[su]\d+le)$/.test(a.codec_name);
  const containerOk = /mov|matroska|mp3|wav|aac|ogg|flac/.test(j.format.format_name);
  return {
    duration: Number(j.format.duration ?? v?.duration ?? a?.duration ?? 0),
    width: v ? (rot ? v.height : v.width) : null,
    height: v ? (rot ? v.width : v.height) : null,
    fps: v && n && d ? n / d : null,
    hasVideo: !!v, hasAudio: !!a, webSafe: videoOk && audioOk && containerOk,
  };
}

/** Loudness per 1/50 s as 0-100 integers, for the timeline waveform. */
export async function peaks(file: string) {
  const RATE = 8000, STEP = RATE / 50, out: number[] = [];
  let max = 0, n = 0, carry: Buffer | null = null;
  await ffmpeg([...input(file), "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], (b) => {
    if (carry) b = Buffer.concat([carry, b]);
    const even = b.length & ~1;
    for (let i = 0; i < even; i += 2) {
      max = Math.max(max, Math.abs(b.readInt16LE(i)));
      if (++n === STEP) out.push(Math.round((max / 32768) * 100)), (max = n = 0);
    }
    carry = even < b.length ? b.subarray(even) : null;
  });
  return out;
}

/** Makes every helper file for an upload. Returns variant name to file name inside `dir`. */
export async function ingest(kind: string, src: string, dir: string) {
  const variants: Record<string, string> = {}, at = (f: string) => path.join(dir, f);
  if (kind === "image") {
    const svg = src.endsWith(".svg");
    const img = () => sharp(src, { limitInputPixels: 150e6, density: svg ? 192 : undefined }).autoOrient();
    const m = await sharp(src, { limitInputPixels: 150e6, density: svg ? 192 : undefined }).metadata().catch(unreadable);
    const { width, height } = m.autoOrient;
    if (svg) await img().resize(2048, 2048, { fit: "inside" }).png().toFile(at((variants.master = "master.png")));
    await img().resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toFile(at((variants.preview = "preview.webp")));
    await img().resize(480, 480, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#2a2a2c" }).jpeg({ quality: 78 }).toFile(at((variants.poster = "poster.jpg")));
    return { variants, info: { duration: null, width, height, fps: null, hasAudio: false } };
  }
  const p = await probe(src);
  if (kind === "video" && !p.hasVideo) throw new Unreadable("this file has no picture, only sound");
  if (kind === "audio" && !p.hasAudio) throw new Unreadable("this file has no sound");
  if (!(p.duration > 0)) {
    // Browser recordings carry no duration, so rewrite the container once to learn it.
    const fixed = at("fixed.mkv");
    await ffmpeg([...input(src), "-c", "copy", fixed]);
    p.duration = (await probe(fixed)).duration;
    if (!(p.duration > 0)) throw new Unreadable("could not read the length of this file");
  }
  if (p.hasAudio) {
    await writeFile(at((variants.peaks = "peaks.json")), JSON.stringify(await peaks(src)));
  }
  if (kind === "audio") {
    if (!p.webSafe) await ffmpeg([...input(src), "-vn", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", at((variants.master = "master.m4a"))]);
    return { variants, info: p };
  }
  // Small, seek-friendly copy used while editing. The original is only read again at export.
  await ffmpeg([
    ...input(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", `scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)',${EVEN}`,
    ...X264, "-preset", "veryfast", "-crf", "25", "-g", "15", "-c:a", "aac", "-b:a", "160k", "-ac", "2", at((variants.proxy = "proxy.mp4")),
  ]);
  if (!p.webSafe) {
    await ffmpeg([
      ...input(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", EVEN, ...X264, "-preset", "fast", "-crf", "17", "-g", "60",
      "-c:a", "aac", "-b:a", "256k", at((variants.master = "master.mp4")),
    ]);
  }
  await ffmpeg(["-ss", String(Math.min(1, p.duration / 4)), ...input(at("proxy.mp4")), "-frames:v", "1", "-vf", "scale=480:480:force_original_aspect_ratio=decrease", at((variants.poster = "poster.jpg"))]);
  const tiles = Math.max(1, Math.min(60, Math.ceil(p.duration)));
  await ffmpeg([...input(at("proxy.mp4")), "-vf", `fps=${tiles / p.duration},scale=-2:72,tile=${tiles}x1`, "-frames:v", "1", "-q:v", "5", at((variants.strip = "strip.jpg"))]);
  return { variants, info: p };
}

export async function derive(op: string, src: string, out: string, dir: string) {
  const p = await probe(src);
  const audioOnly = !p.hasVideo || op === "audio";
  const AAC = ["-c:a", "aac", "-b:a", "256k"];
  if (op === "denoise" || op === "enhance" || op === "audio") {
    const af = {
      denoise: "highpass=f=70,afftdn=nr=18:nf=-30:tn=1",
      enhance: "highpass=f=80,equalizer=f=3000:t=q:w=1:g=2.5,acompressor=threshold=-20dB:ratio=3:attack=8:release=160,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000",
      audio: "anull",
    }[op];
    await ffmpeg([...input(src), ...(audioOnly ? ["-vn"] : ["-map", "0:v:0", "-map", "0:a:0", ...X264, "-preset", "fast", "-crf", "17"]), "-af", af, ...AAC, out]);
  } else if (op === "stabilize") {
    const trf = path.join(dir, "motion.trf");
    await ffmpeg([...input(src), "-an", "-vf", `vidstabdetect=shakiness=6:accuracy=15:result=${trf}`, "-f", "null", "-"]);
    await ffmpeg([...input(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", `vidstabtransform=input=${trf}:smoothing=20:optzoom=1,unsharp=5:5:0.5,${EVEN}`, ...X264, "-preset", "fast", "-crf", "17", ...AAC, out]);
  } else if (op === "reverse") {
    if (audioOnly) return void (await ffmpeg([...input(src), "-vn", "-af", "areverse", ...AAC, out]));
    // The reverse filter holds every frame in memory, so long videos are done in short pieces and joined back to front.
    const STEP = 3, n = Math.max(1, Math.ceil(p.duration / STEP - 0.02)), fps = Math.min(60, p.fps ?? 30), list: string[] = [];
    await mkdir(path.join(dir, "seg"), { recursive: true });
    for (let i = n - 1; i >= 0; i--) {
      const seg = path.join(dir, "seg", `${i}.mp4`);
      await ffmpeg(["-ss", String(i * STEP), "-t", i === n - 1 ? String(p.duration - i * STEP + 1) : String(STEP), ...input(src), "-an", "-vf", `fps=${fps},reverse,setpts=PTS-STARTPTS,${EVEN}`, ...X264, "-preset", "fast", "-crf", "17", seg]);
      list.push(`file '${seg}'`);
    }
    const txt = path.join(dir, "seg", "list.txt");
    await writeFile(txt, list.join("\n"));
    const joined = ["-f", "concat", "-safe", "0", "-i", txt];
    await ffmpeg(p.hasAudio
      ? [...joined, ...input(src), "-map", "0:v", "-map", "1:a:0", "-c:v", "copy", "-af", "areverse", ...AAC, "-movflags", "+faststart", out]
      : [...joined, "-c", "copy", "-movflags", "+faststart", out]);
  } else throw new Error(`unknown tool ${op}`);
}

export const sizeOf = async (f: string) => (await stat(f)).size;
