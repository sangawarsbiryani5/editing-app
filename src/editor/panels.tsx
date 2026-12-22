"use client";
import { ArrowDown, ArrowUp, Brush, Captions, Circle, Eraser, Eye, EyeOff, FileUp, Film, Image as ImageIcon, Lock, LockOpen, Mic, MousePointer2, Music, Plus, RefreshCw, Search, Square, Type, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ColorInput, cx, IconButton, Input, Segmented, Slider, Soon } from "@/components/ui";
import { TemplateArt } from "@/components/template-card";
import { FILTERS, type Adjust } from "@/engine/adjust";
import { editUrl, loadImage, posterUrl } from "@/engine/assets";
import { drawShape, drawSticker } from "@/engine/draw";
import { addClip, addTrack, assetClip, findClip, insertDoc, isPhoto, newId, replaceMedia, shapeClip, stickerClip, textClip } from "@/engine/ops";
import { Compositor, type Picture } from "@/engine/render";
import { SHAPES, TRANSITIONS, type Clip, type Doc, type TransitionType } from "@/engine/schema";
import { parseSrt, toSrt } from "@/engine/srt";
import { STICKERS } from "@/engine/stickers";
import { clipEnd, docDuration, prevClip } from "@/engine/timing";
import { api } from "@/lib/api";
import { useLibrary } from "@/lib/library";
import { TEMPLATES } from "@/lib/templates";
import { toast } from "@/lib/toast";
import type { AssetInfo } from "@/lib/types";
import { ACCEPT, save } from "@/lib/upload";
import { CanvasSettings } from "./canvas-settings";
import { Swatches } from "./controls";
import { fitTimeline } from "./timeline";
import { edit, editClip, editSel, player, seek, select, settle, useEditor, useSelected, type Panel, type Tool } from "./store";

const add = (c: (d: Doc, t: number) => Clip) => { let id = ""; edit((d) => { const x = c(d, useEditor.getState().time); id = x.id; addClip(d, x); }); select(id); };
export const addAsset = (a: AssetInfo) => {
  if (a.status !== "ready") return toast(a.status === "failed" ? a.error ?? "This file could not be read" : "Still preparing this file");
  if (a.kind === "lut") return editSel((x) => void (x.lut = { assetId: a.id, amount: 1 }));
  const { doc } = useEditor.getState();
  if (isPhoto(doc) && a.kind !== "image") return toast("Photo projects take pictures only. Open a video project for this file.");
  add((d, t) => {
    const c = assetClip(d, a, t);
    if (isPhoto(d) && d.tracks.length) (c.w *= 0.5), (c.h *= 0.5);
    // On the timeline, a new clip follows the last one unless the playhead sits in empty space.
    if (!isPhoto(d) && a.kind === "video") { const m = d.tracks.find((x) => x.kind === "visual" && !x.locked); if (m?.clips.some((o) => t < clipEnd(o) - 0.05)) c.start = Math.max(...m.clips.map(clipEnd)); }
    return c;
  });
};

const Head = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="flex h-12 shrink-0 items-center justify-between px-4"><h2 className="text-[14px] font-semibold">{title}</h2>{children}</div>;
const Body = ({ children }: { children: React.ReactNode }) => <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6">{children}</div>;
const Sub = ({ children }: { children: React.ReactNode }) => <h3 className="text-[12.5px] font-semibold text-muted">{children}</h3>;

export function SidePanel({ panel }: { panel: Panel }) {
  switch (panel) {
    case "media": return <Media />;
    case "audio": return <AudioPanel />;
    case "text": return <TextTools />;
    case "elements": return <Elements />;
    case "filters": return <Filters />;
    case "transitions": return <Transitions />;
    case "templates": return <TemplatesPanel />;
    case "draw": return <Draw />;
    case "retouch": return <Retouch />;
    case "layers": return <Layers />;
    case "canvas": return <><Head title="Canvas" /><div className="overflow-y-auto"><CanvasSettings /></div></>;
  }
}

/* ---- Files ---- */

export function UploadButton({ accept = ACCEPT, label = "Upload", onDone }: { accept?: string; label?: string; onDone?: (a: AssetInfo[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return <>
    <Button look="primary" className="w-full" onClick={() => ref.current!.click()}><FileUp className="size-4" />{label}</Button>
    <input ref={ref} type="file" multiple hidden accept={accept} onChange={async (e) => { const files = [...e.target.files!]; e.target.value = ""; const done = await useLibrary.getState().add(files); onDone?.(done); }} />
  </>;
}

export function UploadList() {
  const ups = useLibrary((s) => s.uploads), { retry, dismiss } = useLibrary.getState();
  return <>{ups.map((u) => (
    <div key={u.key} className="rounded-lg bg-raised px-3 py-2">
      <div className="flex items-center gap-2 text-[12.5px]"><span className="flex-1 truncate">{u.name}</span>
        {u.error ? <IconButton label="Try again" className="!size-6" onClick={() => retry(u.key)}><RefreshCw /></IconButton> : <span className="font-mono text-muted">{Math.round(u.progress * 100)}%</span>}
        <IconButton label={u.error ? "Dismiss" : "Cancel upload"} className="!size-6" onClick={() => dismiss(u.key)}><X /></IconButton></div>
      {u.error ? <p className="text-[12px] text-danger">{u.error}</p> : <div className="mt-1.5 h-1 overflow-hidden rounded bg-hover"><div className="h-full bg-accent" style={{ width: `${u.progress * 100}%` }} /></div>}
    </div>
  ))}</>;
}

const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;

function Media() {
  const assets = useLibrary((s) => s.assets), loaded = useLibrary((s) => s.loaded), photo = useEditor((s) => isPhoto(s.doc)), sel = useSelected(), [q, setQ] = useState(""), [kind, setKind] = useState<"all" | "video" | "image">("all");
  const list = [...assets.values()].filter((a) => (a.kind === "video" && !photo) || a.kind === "image").filter((a) => (kind === "all" || a.kind === kind) && a.name.toLowerCase().includes(q.toLowerCase()));
  const swap = sel && (sel.type === "image" || sel.type === "video" || sel.type === "shape");
  return <>
    <Head title="Media" />
    <Body>
      <UploadButton accept={photo ? "image/*" : ACCEPT} onDone={(l) => { const { doc } = useEditor.getState(); if (docDuration(doc) === 0) l.filter((a) => a.status === "ready").forEach(addAsset), !isPhoto(useEditor.getState().doc) && setTimeout(fitTimeline); }} />
      <UploadList />
      {assets.size > 6 && <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted" /><Input aria-label="Search files" placeholder="Search files" className="!h-9 pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      {!photo && <Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "video", label: "Video" }, { value: "image", label: "Pictures" }]} />}
      {loaded && !list.length && <p className="text-[13px] text-muted">{assets.size ? "Nothing matches." : photo ? "Add a picture to start. You can also drop files on the canvas." : "Add video, pictures or music. You can also drop files anywhere in the editor."}</p>}
      <div className="grid grid-cols-2 gap-2">
        {list.map((a) => (
          <div key={a.id} className="group relative">
            <button type="button" draggable={a.status === "ready"} onDragStart={(e) => e.dataTransfer.setData("application/x-asset", a.id)} onClick={() => addAsset(a)} title={`Add ${a.name}`} className="block w-full text-left">
              <span className="relative block aspect-video overflow-hidden rounded-lg bg-raised">
                {posterUrl(a) ? <img src={posterUrl(a)!} alt="" loading="lazy" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-[11.5px] text-muted">{a.status === "failed" ? "Could not read" : "Preparing…"}</span>}
                {a.duration != null && <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10.5px] text-white">{length(a.duration)}</span>}
              </span>
              <span className="mt-1 block truncate text-[12px] text-muted">{a.name}</span>
            </button>
            {swap && a.status === "ready" && <button type="button" onClick={() => editClip(sel.id, (c) => replaceMedia(c, a))} className="absolute left-1 top-1 rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink opacity-0 focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">Replace selected</button>}
          </div>
        ))}
      </div>
      <p className="border-t border-line pt-3 text-[12.5px] text-muted">Stock photos and video <Soon /></p>
    </Body>
  </>;
}

/* ---- Audio ---- */

function AudioPanel() {
  const assets = useLibrary((s) => s.assets), list = [...assets.values()].filter((a) => a.kind === "audio"), withSound = [...assets.values()].filter((a) => a.kind === "video" && a.hasAudio), [busy, setBusy] = useState("");
  const extract = async (a: AssetInfo) => {
    setBusy(a.id);
    try { const lib = useLibrary.getState(), n = await api(`assets/${a.id}/derive`, { body: { op: "audio" } }); lib.put(n); await lib.whenReady(n.id); } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  };
  return <>
    <Head title="Audio" />
    <Body>
      <UploadButton accept="audio/*,.m4a,.flac" label="Upload music or sound" />
      <UploadList />
      <Recorder />
      {!!list.length && <Sub>Your audio</Sub>}
      {list.map((a) => <AudioRow key={a.id} a={a} />)}
      {!!withSound.length && <><Sub>Take sound from a video</Sub>{withSound.slice(0, 20).map((a) => <div key={a.id} className="flex items-center gap-2 text-[13px]"><Film className="size-4 shrink-0 text-muted" /><span className="flex-1 truncate">{a.name}</span><Button size="sm" busy={busy === a.id} disabled={!!busy} onClick={() => extract(a)}>Extract</Button></div>)}</>}
      <p className="border-t border-line pt-3 text-[12.5px] text-muted">Music library and beat matching <Soon /></p>
    </Body>
  </>;
}

function AudioRow({ a }: { a: AssetInfo }) {
  const el = useRef<HTMLAudioElement | null>(null), [on, setOn] = useState(false);
  useEffect(() => () => el.current?.pause(), []);
  const listen = () => {
    if (on) return el.current?.pause();
    el.current ??= Object.assign(new Audio(editUrl(a)), { onpause: () => setOn(false), onplay: () => setOn(true) });
    el.current.currentTime = 0;
    void el.current.play();
  };
  return (
    <div draggable={a.status === "ready"} onDragStart={(e) => e.dataTransfer.setData("application/x-asset", a.id)} className="flex items-center gap-1 rounded-lg bg-raised py-1 pl-1 pr-1">
      <IconButton label={on ? "Stop" : `Listen to ${a.name}`} disabled={a.status !== "ready"} onClick={listen}>{on ? <Square /> : <Music />}</IconButton>
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{a.name}</span><span className="block font-mono text-[11px] text-muted">{a.status === "ready" ? length(a.duration ?? 0) : a.status === "failed" ? "could not read" : "preparing"}</span></span>
      <IconButton label={`Add ${a.name} to the timeline`} disabled={a.status !== "ready"} onClick={() => addAsset(a)}><Plus /></IconButton>
    </div>
  );
}

function Recorder() {
  const rec = useRef<MediaRecorder | null>(null), [since, setSince] = useState(0), [now, setNow] = useState(0), [along, setAlong] = useState(true);
  useEffect(() => { if (!since) return; const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, [since]);
  useEffect(() => () => { if (rec.current?.state === "recording") rec.current.stop(); }, []);
  const start = async () => {
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return toast("The browser has no access to a microphone. Allow it in the address bar and try again.", "error"); }
    const type = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)), r = (rec.current = new MediaRecorder(stream, { mimeType: type })), parts: Blob[] = [], at = useEditor.getState().time;
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setSince(0);
      player.current?.pause();
      const mp4 = r.mimeType.includes("mp4"), d = new Date(), name = `Voiceover ${d.toLocaleDateString("en-GB").replace(/\//g, "-")} ${d.getHours()}.${String(d.getMinutes()).padStart(2, "0")}.${mp4 ? "m4a" : "weba"}`;
      const [a] = await useLibrary.getState().add([new File(parts, name)]);
      if (a?.status === "ready") add((doc) => assetClip(doc, a, at));
    };
    r.start(1000);
    setNow(Date.now());
    setSince(Date.now());
    if (along) void player.current?.play();
  };
  return (
    <div className="space-y-2.5 rounded-xl border border-line p-3">
      <div className="flex items-center gap-3">
        <button type="button" aria-label={since ? "Stop recording" : "Record voiceover"} onClick={() => (since ? rec.current?.stop() : start())} className={cx("grid size-10 place-items-center rounded-full", since ? "bg-danger text-black" : "bg-raised text-danger hover:bg-hover")}>{since ? <Square className="size-4 fill-current" /> : <Mic className="size-4.5" />}</button>
        <div><div className="text-[13px] font-medium">{since ? "Recording" : "Record voiceover"}</div><div className="font-mono text-[12px] text-muted">{since ? length((now - since) / 1000) : "starts at the playhead"}</div></div>
      </div>
      <label className="flex items-center gap-2 text-[12.5px] text-muted"><input type="checkbox" className="accent-[var(--accent)]" checked={along} onChange={(e) => setAlong(e.target.checked)} />Play the project while recording. Use headphones.</label>
    </div>
  );
}

/* ---- Text and captions ---- */

const STYLES: { name: string; style: Partial<NonNullable<Clip["text"]>>; k: number; anim?: Clip["anim"] }[] = [
  { name: "Heading", k: 0.12, style: { font: "Poppins", weight: 800 } },
  { name: "Subheading", k: 0.065, style: { font: "Poppins", weight: 600 } },
  { name: "Body text", k: 0.042, style: { font: "Inter", weight: 400, lineHeight: 1.35 } },
  { name: "Punch", k: 0.16, style: { font: "Anton", weight: 400, upper: true, color: "#ffe600", stroke: 6, strokeColor: "#000000" }, anim: { in: "pop", out: "none", duration: 0.35 } },
  { name: "Label", k: 0.05, style: { font: "Archivo Black", weight: 400, color: "#111111", bg: "#ffe14a", bgPad: 18, bgRadius: 8 }, anim: { in: "rise", out: "fade", duration: 0.35 } },
  { name: "Handwritten", k: 0.13, style: { font: "Caveat", weight: 700 }, anim: { in: "fade", out: "fade", duration: 0.5 } },
  { name: "Elegant", k: 0.11, style: { font: "Playfair Display", weight: 700, italic: true, color: "#f6e7cb" }, anim: { in: "blur", out: "fade", duration: 0.7 } },
  { name: "Terminal", k: 0.05, style: { font: "Space Mono", weight: 700, color: "#7dff9b", align: "left" }, anim: { in: "typewriter", out: "none", duration: 1.4 } },
  { name: "Sunset", k: 0.15, style: { font: "Bebas Neue", weight: 400, color: "#ffe14a", gradient: "#ff3d71", spacing: 30 }, anim: { in: "words", out: "none", duration: 0.7 } },
  { name: "शीर्षक", k: 0.13, style: { font: "Baloo 2", weight: 800, color: "#ffffff" } },
];
const CAPTION = { font: "Poppins", weight: 800, color: "#ffffff", stroke: 5, strokeColor: "#000000", accent: "#ffd23f" };
const captionClip = (d: Doc, start: number, duration: number, text: string): Clip => {
  const m = Math.min(d.width, d.height), c = textClip(d, start, { ...CAPTION, text, size: Math.round(m * 0.062), stroke: m * 0.005 }, { duration, y: d.height * (d.height > d.width ? 0.74 : 0.86), caption: true, name: text.slice(0, 60), anim: { in: "karaoke", out: "none", duration: 0.3 } });
  return c;
};

function TextTools() {
  const photo = useEditor((s) => isPhoto(s.doc));
  return <>
    <Head title="Text" />
    <Body>
      <div className="grid grid-cols-2 gap-2">
        {STYLES.map((s) => (
          <button key={s.name} type="button" className="grid h-16 place-items-center overflow-hidden rounded-lg bg-raised px-2 hover:bg-hover"
            onClick={() => add((d, t) => textClip(d, t, { ...s.style, text: s.name === "Body text" ? "Add your text here" : s.name, size: Math.round(Math.min(d.width, d.height) * s.k) }, { name: s.name, ...(s.anim && !photo ? { anim: s.anim } : {}) }))}>
            <span className="max-w-full truncate" style={{ fontFamily: `"${s.style.font}"`, fontWeight: s.style.weight, fontStyle: s.style.italic ? "italic" : undefined, color: s.style.color ?? undefined, textTransform: s.style.upper ? "uppercase" : undefined, fontSize: s.k > 0.1 ? 21 : s.k > 0.055 ? 17 : 14, background: s.style.bg, padding: s.style.bg ? "1px 8px" : 0, borderRadius: 4 }}>{s.name}</span>
          </button>
        ))}
      </div>
      {!photo && <CaptionsTool />}
    </Body>
  </>;
}

function CaptionsTool() {
  const doc = useEditor((s) => s.doc), file = useRef<HTMLInputElement>(null), [script, setScript] = useState<string | null>(null);
  const caps = useMemo(() => doc.tracks.flatMap((t) => t.clips.filter((c) => c.caption)).sort((a, b) => a.start - b.start), [doc]);
  const put = (cues: { start: number; end: number; text: string }[]) => edit((d) => { const tr = d.tracks.find((t) => t.clips.length && t.clips.every((c) => c.caption)) ?? addTrack(d, "text"); if (!tr.clips.length) tr.name = "Captions"; for (const c of cues) addClip(d, captionClip(d, c.start, c.end - c.start, c.text), tr.id); });
  const fromScript = () => {
    const words = script!.split(/\s+/).filter(Boolean), at = useEditor.getState().time, end = Math.max(docDuration(doc), at + words.length / 2.6), n = 4, groups = Array.from({ length: Math.ceil(words.length / n) }, (_, i) => words.slice(i * n, i * n + n).join(" "));
    const total = groups.reduce((s, g) => s + g.length, 0);
    let t = at;
    put(groups.map((text) => { const d = ((end - at) * text.length) / total, c = { start: t, end: t + d, text }; t += d; return c; }));
    setScript(null);
  };
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center justify-between"><Sub>Captions</Sub><span className="text-[12px] text-muted">Automatic captions <Soon /></span></div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => put([{ start: useEditor.getState().time, end: useEditor.getState().time + 2, text: "New caption" }])}><Captions className="size-4" />Add</Button>
        <Button size="sm" onClick={() => setScript("")}>From a script</Button>
        <Button size="sm" onClick={() => file.current!.click()}>Import SRT</Button>
        {!!caps.length && <Button size="sm" onClick={() => { const u = URL.createObjectURL(new Blob([toSrt(caps.map((c) => ({ start: c.start, end: clipEnd(c), text: c.text!.text })))], { type: "application/x-subrip" })); save(u, `${useEditor.getState().name}.srt`); setTimeout(() => URL.revokeObjectURL(u), 5000); }}>Export SRT</Button>}
      </div>
      <input ref={file} type="file" hidden accept=".srt,.vtt" onChange={async (e) => { const cues = parseSrt(await e.target.files![0].text()); e.target.value = ""; if (cues.length) put(cues), toast(`Added ${cues.length} captions`, "ok"); else toast("No captions found in that file", "error"); }} />
      {script !== null && <div className="space-y-2">
        <textarea autoFocus aria-label="Script" rows={5} value={script} onChange={(e) => setScript(e.target.value)} placeholder="Paste what is said. It is spread evenly from the playhead to the end, and you can adjust the timing after." className="w-full rounded-lg border border-line bg-bg p-2.5 text-[13px] focus:border-accent focus:outline-none" />
        <div className="flex gap-2"><Button size="sm" look="primary" disabled={!script.trim()} onClick={fromScript}>Make captions</Button><Button size="sm" look="ghost" onClick={() => setScript(null)}>Cancel</Button></div>
      </div>}
      <div className="space-y-1">{caps.map((c) => (
        <div key={c.id} className="flex gap-2 rounded-lg bg-raised p-1.5">
          <button type="button" className="pt-1 font-mono text-[11px] text-muted hover:text-ink" onClick={() => (select(c.id), seek(c.start + 0.01))}>{length(c.start)}</button>
          <input aria-label="Caption text" className="min-w-0 flex-1 rounded bg-transparent px-1 text-[13px] focus:bg-bg focus:outline-none" value={c.text!.text} onFocus={() => select(c.id)} onBlur={settle} onChange={(e) => editClip(c.id, (x) => { x.text!.text = e.target.value; x.name = e.target.value.slice(0, 60) || "Caption"; }, "cap")} />
        </div>
      ))}</div>
    </div>
  );
}

/* ---- Shapes and stickers ---- */

function Glyph({ paint }: { paint: (ctx: CanvasRenderingContext2D) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current!.getContext("2d")!; c.clearRect(0, 0, 64, 64); paint(c); }, [paint]);
  return <canvas ref={ref} width={64} height={64} className="size-8" />;
}
const fake = { width: 100, height: 100 } as Doc;
const SHAPE_ART = SHAPES.map((k) => ({ k, paint: (ctx: CanvasRenderingContext2D) => { ctx.setTransform(1, 0, 0, 1, 4, k === "line" ? 28 : k === "arrow" ? 14 : 4); drawShape(ctx, shapeClip(fake, 0, k, "#d5d5dc"), 56, k === "line" ? 6 : k === "arrow" ? 36 : 56, 1); ctx.resetTransform(); } }));
const STICKER_ART = Object.keys(STICKERS).map((k) => ({ k, paint: (ctx: CanvasRenderingContext2D) => drawSticker(ctx, stickerClip(fake, 0, k, "#d5d5dc"), 64, 64) }));

function Elements() {
  const [q, setQ] = useState("");
  return <>
    <Head title="Elements" />
    <Body>
      <Sub>Shapes and frames</Sub>
      <div className="grid grid-cols-5 gap-1.5">{SHAPE_ART.map(({ k, paint }) => <button key={k} type="button" title={k} aria-label={`Add ${k}`} onClick={() => add((d, t) => shapeClip(d, t, k))} className="grid aspect-square place-items-center rounded-lg bg-raised hover:bg-hover"><Glyph paint={paint} /></button>)}</div>
      <Sub>Stickers and icons</Sub>
      <Input aria-label="Search stickers" placeholder="Search, for example food or arrow" className="!h-9" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid grid-cols-5 gap-1.5">{STICKER_ART.filter((s) => s.k.includes(q.toLowerCase().trim().replace(/ /g, "-")) || (TAGS[q.toLowerCase().trim()] ?? []).includes(s.k)).map(({ k, paint }) => <button key={k} type="button" title={k.replace(/-/g, " ")} aria-label={`Add ${k.replace(/-/g, " ")}`} onClick={() => add((d, t) => stickerClip(d, t, k))} className="grid aspect-square place-items-center rounded-lg bg-raised hover:bg-hover"><Glyph paint={paint} /></button>)}</div>
    </Body>
  </>;
}
const TAGS: Record<string, string[]> = {
  food: ["utensils", "chef-hat", "coffee", "pizza", "cooking-pot", "soup", "drumstick", "ice-cream-cone", "wheat", "cake"], restaurant: ["utensils", "chef-hat", "cooking-pot", "soup"],
  money: ["indian-rupee", "dollar-sign", "percent", "tag"], sale: ["percent", "tag", "shopping-bag", "shopping-cart", "gift"], party: ["party-popper", "cake", "gift", "sparkles"], travel: ["plane", "car", "map-pin", "mountain", "tree-palm", "globe"],
  social: ["heart", "thumbs-up", "message-circle", "bell", "send", "bookmark"], emoji: ["face-slightly-smiling", "face-grinning", "face-slightly-frowning", "face-angry"],
};

/* ---- Filters ---- */

function Filters() {
  const c = useSelected(), assets = useLibrary((s) => s.assets), pic = c && (c.type === "image" || c.type === "video") ? c : null, a = pic?.assetId ? assets.get(pic.assetId) : undefined;
  const [mine, setMine] = useState<{ id: string; name: string; adjust: Adjust }[]>([]);
  useEffect(() => { try { setMine(JSON.parse(localStorage.getItem("filters") ?? "[]")); } catch {} }, []);
  const keep = (l: typeof mine) => { setMine(l); localStorage.setItem("filters", JSON.stringify(l)); };
  const groups = [...new Set(FILTERS.map((f) => f.group))], apply = (id: string | null, adjust?: Adjust) => {
    const go = (x: Clip) => { if (!id) delete x.filter; else x.filter = { id, amount: x.filter?.id === id ? x.filter.amount : 1, ...(adjust ? { adjust } : {}) }; };
    if (pic) return editSel(go);
    const { doc } = useEditor.getState(), all = doc.tracks.flatMap((t) => t.clips).filter((x) => x.type === "image" || x.type === "video");
    if (!all.length) return toast("Add a picture or video first");
    edit((d) => { for (const x of all) go(findClip(d, x.id)!.c); });
  };
  return <>
    <Head title="Filters"><Button size="sm" look="ghost" onClick={() => apply(null)}>Remove</Button></Head>
    <Body>
      <p className="text-[12.5px] text-muted">{pic ? "Applies to the selected clip." : "Nothing is selected, so a filter applies to every picture and video."} {pic?.filter && "Set the strength under Colour."}</p>
      {groups.map((g) => <div key={g} className="space-y-2"><Sub>{g}</Sub><div className="grid grid-cols-3 gap-2">{FILTERS.filter((f) => f.group === g).map((f) => <FilterTile key={f.id} name={f.name} adjust={f.adjust} asset={a} on={pic?.filter?.id === f.id} onClick={() => apply(f.id)} />)}</div></div>)}
      <div className="space-y-2"><Sub>Your filters</Sub>
        {!!mine.length && <div className="grid grid-cols-3 gap-2">{mine.map((f) => <div key={f.id} className="group relative"><FilterTile name={f.name} adjust={f.adjust} asset={a} on={pic?.filter?.id === f.id} onClick={() => apply(f.id, f.adjust)} /><button type="button" aria-label={`Remove ${f.name}`} className="absolute right-1 top-1 rounded bg-black/70 p-0.5 text-white" onClick={() => keep(mine.filter((x) => x.id !== f.id))}><X className="size-3" /></button></div>)}</div>}
        <Button size="sm" disabled={!pic?.adjust || !Object.keys(pic.adjust).length} onClick={() => keep([...mine, { id: newId(), name: `My look ${mine.length + 1}`, adjust: { ...pic!.adjust } as Adjust }])}>Save current adjustments as a filter</Button>
        <p className="text-[12px] text-muted">Saved in this browser.</p>
      </div>
    </Body>
  </>;
}

let tileComp: Compositor | null = null;
const samples = new Map<string, Promise<Picture | null>>();
function sample(a?: AssetInfo): Promise<Picture | null> {
  const url = a && posterUrl(a), k = url ?? "";
  if (!samples.has(k)) samples.set(k, url ? loadImage(url).catch(() => null) : Promise.resolve(scene()));
  return samples.get(k)!;
}
/** A small landscape, so filters show something before any picture is added. */
function scene(): Picture {
  const c = document.createElement("canvas"), x = c.getContext("2d")!;
  (c.width = 160), (c.height = 120);
  let g = x.createLinearGradient(0, 0, 0, 80);
  g.addColorStop(0, "#5f9fd6"), g.addColorStop(1, "#ffd9b0");
  (x.fillStyle = g), x.fillRect(0, 0, 160, 120);
  (x.fillStyle = "#fff3cf"), x.beginPath(), x.arc(112, 42, 13, 0, 7), x.fill();
  for (const [col, y, a] of [["#6b7fa8", 62, 14], ["#48785a", 80, 9], ["#c9683f", 100, 5]] as const) {
    x.fillStyle = col;
    x.beginPath(), x.moveTo(0, 120);
    for (let i = 0; i <= 160; i += 4) x.lineTo(i, y + Math.sin(i / 19 + y) * a + Math.sin(i / 7) * 2);
    x.lineTo(160, 120), x.fill();
  }
  return { image: c, width: 160, height: 120 };
}

function FilterTile({ name, adjust, asset, on, onClick }: { name: string; adjust: Adjust; asset?: AssetInfo; on?: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let off = false;
    sample(asset).then((p) => {
      if (off || !p || !ref.current) return;
      const k = Math.max(160 / p.width, 120 / p.height), c = { id: name, type: "image", name, assetId: "s", start: 0, duration: 1, x: 80, y: 60, w: p.width * k, h: p.height * k, adjust } as Clip;
      const d: Doc = { v: 1, kind: "photo", width: 160, height: 120, fps: 30, background: { type: "none" }, tracks: [{ id: "t", kind: "visual", name: "", clips: [c] }] };
      (tileComp ??= new Compositor()).render(ref.current.getContext("2d")!, d, 0, { image: () => p, video: () => null, lut: () => null }, 1);
    });
    return () => void (off = true);
  }, [name, adjust, asset]);
  return <button type="button" aria-pressed={!!on} onClick={onClick} className="w-full text-left"><canvas ref={ref} width={160} height={120} className={cx("w-full rounded-lg", on && "outline-2 outline-offset-2 outline-accent")} /><span className={cx("mt-1 block truncate text-[12px]", on ? "font-semibold" : "text-muted")}>{name}</span></button>;
}

/* ---- Transitions ---- */

const TR_LABEL: Record<TransitionType, string> = { dissolve: "Cross dissolve", fade: "Fade through", "slide-left": "Slide left", "slide-right": "Slide right", "slide-up": "Slide up", "slide-down": "Slide down", push: "Push", "wipe-right": "Wipe right", "wipe-down": "Wipe down", iris: "Iris", zoom: "Zoom", spin: "Spin", blur: "Blur", glitch: "Glitch" };
function Transitions() {
  const c = useSelected(), [edge, setEdge] = useState<"in" | "out">("in"), ok = c && c.type !== "audio", key = edge === "in" ? "transIn" as const : "transOut" as const, cur = ok ? c[key] : undefined, doc = useEditor((s) => s.doc);
  const joined = ok && prevClip(findClip(doc, c.id)!.tr, c);
  const set = (t: TransitionType | null) => editSel((x) => { if (t) x[key] = { type: t, duration: Math.min(x[key]?.duration ?? 0.6, x.duration) }; else delete x[key]; });
  const preview = () => { if (!c) return; seek(Math.max(0, edge === "in" ? c.start - 0.5 : clipEnd(c) - (c.transOut?.duration ?? 0) - 0.5)); void player.current?.play(); };
  const everywhere = () => edit((d) => { for (const tr of d.tracks) if (tr.kind === "visual" && !tr.locked) for (const x of tr.clips) if (prevClip(tr, x)) x.transIn = { ...cur! }; });
  return <>
    <Head title="Transitions" />
    <Body>
      {!ok ? <p className="text-[13px] text-muted">Select a clip on the timeline, then choose how it arrives or leaves.</p> : <>
        <Segmented label="Where" value={edge} onChange={setEdge} options={[{ value: "in", label: "Start of clip" }, { value: "out", label: "End of clip" }]} />
        <p className="text-[12.5px] text-muted">{edge === "in" ? (joined ? `Blends from "${joined.name}" into this clip.` : "This clip appears from nothing. Place it right after another clip to blend the two.") : "Used when no clip follows directly."}</p>
        {cur && <div className="space-y-2 rounded-xl border border-line p-3"><Slider label="Length" value={cur.duration} min={0.1} max={Math.max(0.2, Math.min(5, c.duration))} step={0.05} unit="s" onChange={(v) => editSel((x) => x[key] && void (x[key]!.duration = v), "trd")} onDone={settle} />
          <div className="flex flex-wrap gap-2"><Button size="sm" onClick={preview}>Preview</Button>{edge === "in" && <Button size="sm" onClick={everywhere}>Use between all clips</Button>}<Button size="sm" look="ghost" onClick={() => set(null)}>Remove</Button></div></div>}
      </>}
      <div className="grid grid-cols-2 gap-2">{TRANSITIONS.map((t) => <button key={t} type="button" disabled={!ok} aria-pressed={cur?.type === t} onClick={() => (set(t), preview())} className={cx("rounded-lg px-3 py-3 text-left text-[13px] disabled:opacity-45", cur?.type === t ? "bg-accent font-semibold text-accent-ink" : "bg-raised hover:bg-hover")}>{TR_LABEL[t]}</button>)}</div>
    </Body>
  </>;
}

/* ---- Templates ---- */

function TemplatesPanel() {
  const kind = useEditor((s) => s.doc.kind), [q, setQ] = useState("");
  const list = TEMPLATES.filter((t) => (kind === "video" || t.kind === "photo") && `${t.name} ${t.tags} ${t.categories.join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  return <>
    <Head title="Templates" />
    <Body>
      <Input aria-label="Search templates" placeholder="Search templates" className="!h-9" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="text-[12.5px] text-muted">Adds the design at the playhead. Select a placeholder, then use Replace in Media.</p>
      <div className="columns-2 gap-2">{list.map((t) => <button key={t.id} type="button" title={t.name} onClick={() => { let ids: string[] = []; edit((d) => void (ids = insertDoc(d, t.build(), isPhoto(d) ? 0 : useEditor.getState().time))); select(ids.slice(-1)); }} className="mb-2 block w-full overflow-hidden rounded-lg text-left outline-offset-2 hover:outline-2 hover:outline-accent"><TemplateArt t={t} width={220} /></button>)}</div>
    </Body>
  </>;
}

/* ---- Photo tools ---- */

const setTool = (tool: Tool) => useEditor.setState({ tool });
function ToolButtons({ list }: { list: { t: Tool; label: string; icon: React.ReactNode }[] }) {
  const tool = useEditor((s) => s.tool);
  return <div className="grid grid-cols-3 gap-2">{list.map((x) => <button key={x.t} type="button" aria-pressed={tool === x.t} onClick={() => setTool(tool === x.t ? "select" : x.t)} className={cx("grid place-items-center gap-1 rounded-lg py-3 text-[12px] [&_svg]:size-5", tool === x.t ? "bg-accent font-semibold text-accent-ink" : "bg-raised hover:bg-hover")}>{x.icon}{x.label}</button>)}</div>;
}
function BrushSettings({ paint }: { paint?: boolean }) {
  const b = useEditor((s) => s.brush), m = useEditor((s) => Math.max(s.doc.width, s.doc.height)), set = (p: Partial<typeof b>) => useEditor.setState({ brush: { ...b, ...p } });
  return <>
    <Slider label="Size" value={b.size} min={1} max={Math.round(m * 0.25)} onChange={(size) => set({ size })} />
    {paint && <><Slider label="Softness" value={b.soft * 100} min={0} max={100} onChange={(v) => set({ soft: v / 100 })} /><div className="flex items-center gap-2"><ColorInput label="Brush colour" value={b.color} onChange={(color) => set({ color })} /></div><Swatches onPick={(color) => set({ color })} /></>}
  </>;
}
function Draw() {
  return <>
    <Head title="Draw" />
    <Body>
      <ToolButtons list={[{ t: "select", label: "Select", icon: <MousePointer2 /> }, { t: "brush", label: "Brush", icon: <Brush /> }, { t: "erase", label: "Eraser", icon: <Eraser /> }]} />
      <BrushSettings paint />
      <p className="text-[12.5px] text-muted">The brush paints on its own layer. The eraser works on the selected layer, pictures included, and can be undone later under Effects.</p>
      <p className="border-t border-line pt-3 text-[12.5px] text-muted">Selection tools <Soon /></p>
    </Body>
  </>;
}
function Retouch() {
  const c = useSelected();
  return <>
    <Head title="Retouch" />
    <Body>
      <ToolButtons list={[{ t: "heal", label: "Blemish", icon: <Circle /> }, { t: "redeye", label: "Red eye", icon: <Eye /> }, { t: "whiten", label: "Whiten teeth", icon: <Brush /> }]} />
      <BrushSettings />
      <p className="text-[12.5px] text-muted">Pick a tool, set the size a little larger than the spot, then click it on the picture.</p>
      {c?.type === "image" && <div className="space-y-2 border-t border-line pt-3"><Slider label="Skin smoothing" value={(c.adjust as Adjust)?.smooth ?? 0} min={0} max={100} reset={0} onChange={(v) => editClip(c.id, (x) => void (x.adjust = { ...x.adjust, smooth: v }), "sm")} onDone={settle} /><Slider label="Noise reduction" value={(c.adjust as Adjust)?.denoise ?? 0} min={0} max={100} reset={0} onChange={(v) => editClip(c.id, (x) => void (x.adjust = { ...x.adjust, denoise: v }), "dn")} onDone={settle} /></div>}
      <p className="border-t border-line pt-3 text-[12.5px] text-muted">Background removal, object removal and upscaling <Soon /></p>
    </Body>
  </>;
}

const TYPE_ICON = { image: ImageIcon, video: Film, text: Type, shape: Square, sticker: Circle, draw: Brush, audio: Music };
function Layers() {
  const doc = useEditor((s) => s.doc), sel = useEditor((s) => s.sel), [from, setFrom] = useState<string | null>(null);
  const move = (id: string, by: number) => edit((d) => { const i = d.tracks.findIndex((t) => t.id === id), j = Math.max(0, Math.min(d.tracks.length - 1, i + by)), [t] = d.tracks.splice(i, 1); d.tracks.splice(j, 0, t); });
  const flip = (id: string, k: "hidden" | "locked") => edit((d) => { const t = d.tracks.find((x) => x.id === id)!; t[k] = !t[k]; });
  return <>
    <Head title="Layers" />
    <Body>
      {!doc.tracks.length && <p className="text-[13px] text-muted">No layers yet. Add a picture, text or a shape.</p>}
      <div className="space-y-1">
        {[...doc.tracks].reverse().map((t) => { const c = t.clips[0], Icon = TYPE_ICON[c?.type ?? "image"]; if (!c) return null; return (
          <div key={t.id} draggable onDragStart={() => setFrom(t.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (from && from !== t.id) edit((d) => { const i = d.tracks.findIndex((x) => x.id === from), j = d.tracks.findIndex((x) => x.id === t.id), [m] = d.tracks.splice(i, 1); d.tracks.splice(j, 0, m); }); setFrom(null); }}
            className={cx("group flex items-center rounded-lg pl-2.5 pr-0.5", sel.includes(c.id) ? "bg-hover" : "bg-raised/60 hover:bg-raised", t.hidden && "opacity-50")}>
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-[13px]" aria-pressed={sel.includes(c.id)} onClick={(e) => select(c.id, e.shiftKey)}><Icon className="size-4 shrink-0 text-muted" /><span className="truncate">{c.type === "text" ? c.text!.text.split("\n")[0] || "Text" : c.name}</span></button>
            <span className="hidden group-focus-within:flex group-hover:flex"><IconButton label="Move up" className="!size-6" onClick={() => move(t.id, 1)}><ArrowUp /></IconButton><IconButton label="Move down" className="!size-6" onClick={() => move(t.id, -1)}><ArrowDown /></IconButton></span>
            <IconButton label={t.locked ? "Unlock layer" : "Lock layer"} className="!size-7" onClick={() => flip(t.id, "locked")}>{t.locked ? <Lock /> : <LockOpen />}</IconButton>
            <IconButton label={t.hidden ? "Show layer" : "Hide layer"} className="!size-7" onClick={() => flip(t.id, "hidden")}>{t.hidden ? <EyeOff /> : <Eye />}</IconButton>
          </div>
        ); })}
      </div>
    </Body>
  </>;
}
