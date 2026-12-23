"use client";
import { AudioLines, ChevronFirst, ChevronLast, ClipboardPaste, Copy, Eye, EyeOff, Lock, LockOpen, Magnet, Maximize2, Merge, Pause, Play, Plus, Scissors, Snowflake, SquareSplitHorizontal, StepBack, StepForward, Trash2, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import { cx, IconButton } from "@/components/ui";
import { fileUrl } from "@/engine/assets";
import { addClip, addTrack, assetClip, duplicateClips, findClip, freezeAt, mergeClips, moveClip, moveGroup, removeClips, splitClip, trackKindFor, trimClip } from "@/engine/ops";
import type { Clip, Track } from "@/engine/schema";
import { canSound, clipEnd, docDuration, snapToFrame, speedOf, timecode } from "@/engine/timing";
import { useLibrary } from "@/lib/library";
import { toast } from "@/lib/toast";
import { copy, edit, paste, player, seek, select, settle, useEditor } from "./store";

const HEAD = 116, RULER = 26;
const rowH = (t: Track) => (t.kind === "visual" ? 58 : t.kind === "audio" ? 46 : 34);
const TONE: Record<string, string> = {
  video: "bg-[#1f5a61] border-[#3a939c]", image: "bg-[#2b4a7c] border-[#5682c4]", shape: "bg-[#2b4a7c] border-[#5682c4]", sticker: "bg-[#2b4a7c] border-[#5682c4]", draw: "bg-[#2b4a7c] border-[#5682c4]",
  text: "bg-[#54408f] border-[#8c74d1]", audio: "bg-[#22593a] border-[#439a69]",
};

/* ---- Actions shared with the keyboard ---- */

export function splitAtPlayhead() {
  const { doc, sel, time } = useEditor.getState();
  const under = doc.tracks.flatMap((t) => (t.locked ? [] : t.clips)).filter((c) => time > c.start && time < clipEnd(c));
  const ids = (sel.length ? under.filter((c) => sel.includes(c.id)) : under).map((c) => c.id);
  if (!ids.length) return toast("Move the playhead over a clip to split it");
  const made: string[] = [];
  edit((d) => ids.forEach((id) => { const r = splitClip(d, id, time); if (r) made.push(r.id); }));
  if (sel.length && made.length) select(made);
}
export const removeSelected = (ripple = false) => { const { sel } = useEditor.getState(); if (sel.length) edit((d) => removeClips(d, sel, ripple)); };
export const duplicateSelected = () => { const { sel } = useEditor.getState(); let ids: string[] = []; edit((d) => void (ids = duplicateClips(d, sel))); if (ids.length) select(ids); };
const mergeSelected = () => {
  let id: string | null = null;
  edit((d) => void (id = mergeClips(d, useEditor.getState().sel)));
  if (id) select(id);
  else toast("Only neighbouring pieces cut from the same clip can be merged");
};
const freeze = () => {
  const { sel, time } = useEditor.getState();
  let id: string | null = null;
  edit((d) => void (id = sel.length ? freezeAt(d, sel.at(-1)!, time) : null));
  if (id) select(id);
  else toast("Select a video clip to freeze a frame");
};
export const fitTimeline = () => { const w = document.getElementById("timeline-scroll")?.clientWidth ?? 800; useEditor.setState({ pps: Math.min(400, Math.max(2, (w - HEAD - 60) / Math.max(8, docDuration(useEditor.getState().doc) * 1.05))) }); };

export function Timeline() {
  const doc = useEditor((s) => s.doc), pps = useEditor((s) => s.pps), sel = useEditor((s) => s.sel), snap = useEditor((s) => s.snap), magnetic = useEditor((s) => s.magnetic);
  const scroll = useRef<HTMLDivElement>(null), [view, setView] = useState({ left: 0, width: 1200 }), [height, setHeight] = useState(270);
  const dur = docDuration(doc), width = Math.max(view.width - HEAD, (dur + 12) * pps), rows = useMemo(() => [...doc.tracks].reverse(), [doc.tracks]);
  const [drag, setDrag] = useState<{ id: string; start: number; row: string | "new"; snapAt?: number } | null>(null);

  useEffect(() => {
    const el = scroll.current!, upd = () => setView((v) => { const left = Math.floor(el.scrollLeft / 200) * 200; return v.left === left && v.width === el.clientWidth ? v : { left, width: el.clientWidth }; });
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    el.addEventListener("scroll", upd, { passive: true });
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.004), e.clientX - el.getBoundingClientRect().left - HEAD);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => (ro.disconnect(), el.removeEventListener("scroll", upd), el.removeEventListener("wheel", wheel));
  }, []);

  // The first clips on an empty timeline set the zoom.
  const empty = !dur;
  useEffect(() => { if (!empty) fitTimeline(); }, [empty]);

  // Keeps the playhead in view while playing.
  useEffect(() => useEditor.subscribe((s, p) => {
    if (!s.playing || s.time === p.time) return;
    const el = scroll.current, x = s.time * s.pps;
    if (el && (x > el.scrollLeft + el.clientWidth - HEAD - 40 || x < el.scrollLeft)) el.scrollLeft = Math.max(0, x - 60);
  }), []);

  function zoomAt(k: number, x?: number) {
    const el = scroll.current!, { pps, time } = useEditor.getState(), px = x ?? time * pps - el.scrollLeft, t = (el.scrollLeft + px) / pps, next = Math.min(600, Math.max(2, pps * k));
    useEditor.setState({ pps: next });
    requestAnimationFrame(() => (el.scrollLeft = t * next - px));
  }

  const timeAt = (e: { clientX: number }) => { const r = scroll.current!.getBoundingClientRect(); return (e.clientX - r.left - HEAD + scroll.current!.scrollLeft) / useEditor.getState().pps; };

  /** Pulls a time to clip edges, the playhead, or zero when they are close on screen. */
  const snapTo = (times: number[], ignore: string[]) => {
    const s = useEditor.getState();
    if (!s.snap) return null;
    const marks = [0, s.time, ...s.doc.tracks.flatMap((t) => t.clips.filter((c) => !ignore.includes(c.id)).flatMap((c) => [c.start, clipEnd(c)]))];
    let best: { by: number; at: number } | null = null;
    for (const t of times) for (const m of marks) { const by = m - t; if (Math.abs(by) * s.pps < 8 && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: m }; }
    return best;
  };

  const scrub = (e: PE) => {
    if (e.button !== 0) return;
    const go = (ev: { clientX: number }) => seek(snapToFrame(Math.max(0, timeAt(ev)), useEditor.getState().doc.fps)), el = e.currentTarget;
    if (useEditor.getState().playing) player.current?.pause();
    el.setPointerCapture(e.pointerId);
    go(e);
    const mv = (ev: Event) => go(ev as PointerEvent), end = () => (el.removeEventListener("pointermove", mv), el.removeEventListener("pointerup", end), el.removeEventListener("pointercancel", end));
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const grab = (e: PE, c: Clip, tr: Track, mode: "move" | "start" | "end") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const was = useEditor.getState().sel.includes(c.id);
    if (e.shiftKey || e.ctrlKey || e.metaKey) return select(c.id, true);
    if (!was) select(c.id);
    if (tr.locked) return;
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, t0 = timeAt(e), edge = mode === "end" ? clipEnd(c) : c.start, ids = was ? useEditor.getState().sel : [c.id];
    let moved = false, last: typeof drag = null;
    el.setPointerCapture(e.pointerId);
    settle();
    const mv = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4 && (mode !== "move" || Math.abs(ev.clientY - e.clientY) < 6)) return;
      moved = true;
      const dt = timeAt(ev) - t0;
      if (mode !== "move") {
        let t = edge + dt;
        const s = snapTo([t], [c.id]);
        if (s) t = s.at;
        edit((d) => trimClip(d, c.id, mode, t, useLibrary.getState().assets.get(c.assetId ?? "")), "!trim");
        const now = findClip(useEditor.getState().doc, c.id)?.c;
        if (now) seek(mode === "start" ? now.start : Math.max(now.start, clipEnd(now) - 1 / useEditor.getState().doc.fps));
        return;
      }
      let start = Math.max(0, c.start + dt);
      const s = snapTo([start, start + c.duration], ids);
      if (s) start = Math.max(0, start + s.by);
      let row: string = tr.id;
      if (ids.length === 1) {
        const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map((n) => (n as HTMLElement).dataset?.track).find(Boolean), kind = trackKindFor(c);
        const over = hit && useEditor.getState().doc.tracks.find((t) => t.id === hit);
        if (hit === "new") row = "new";
        else if (over && over.kind === kind && !over.locked) row = over.id;
      }
      setDrag((last = { id: c.id, start, row, snapAt: s?.at }));
    };
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", mv);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      setDrag(null);
      settle();
      if (moved && last && ev.type === "pointerup") {
        const l = last;
        edit((d) => (ids.length > 1 ? moveGroup(d, ids, snapToFrame(l.start, d.fps) - c.start) : moveClip(d, c.id, l.start, l.row)));
      } else if (!moved && was) select(c.id);
    };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("application/x-asset"), lib = useLibrary.getState(), row = (e.target as HTMLElement).closest<HTMLElement>("[data-track]")?.dataset.track;
    let at = Math.max(0, timeAt(e));
    const list = id ? [lib.assets.get(id)!] : await lib.add(e.dataTransfer.files);
    edit((d) => {
      for (const a of list) {
        if (a?.status !== "ready" || a.kind === "lut") continue;
        const c = assetClip(d, a, snapToFrame(at, d.fps));
        at += c.duration;
        addClip(d, c, row);
      }
    });
  };

  const one = sel.length ? findClip(doc, sel.at(-1)!)?.c : undefined;
  return (
    <section aria-label="Timeline" className="relative flex shrink-0 flex-col border-t border-line bg-panel" style={{ height: `min(${height}px, 48dvh)` }}>
      <div role="separator" aria-label="Resize timeline" className="absolute inset-x-0 -top-1 z-20 h-2 cursor-ns-resize touch-none" onPointerDown={(e) => {
        const y = e.clientY, h = height, el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        el.onpointermove = (ev) => setHeight(Math.max(150, Math.min(700, h + y - ev.clientY)));
        el.onpointerup = () => (el.onpointermove = null);
      }} />
      <div className="flex h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-2 [scrollbar-width:none]">
        <IconButton label="Split at playhead (S)" onClick={splitAtPlayhead}><Scissors /></IconButton>
        <IconButton label="Delete (Delete)" disabled={!sel.length} onClick={() => removeSelected()}><Trash2 /></IconButton>
        <IconButton label="Delete and close the gap (Shift+Delete)" disabled={!sel.length} onClick={() => removeSelected(true)}><SquareSplitHorizontal /></IconButton>
        <IconButton label="Duplicate (Ctrl+D)" disabled={!sel.length} onClick={duplicateSelected}><Copy /></IconButton>
        <IconButton label="Paste at playhead (Ctrl+V)" onClick={paste}><ClipboardPaste /></IconButton>
        <IconButton label="Merge selected pieces" disabled={sel.length < 2} onClick={mergeSelected}><Merge /></IconButton>
        <IconButton label="Freeze frame" disabled={one?.type !== "video"} onClick={freeze}><Snowflake /></IconButton>
        <Transport />
        <IconButton label="Snap to clips and playhead" active={snap} onClick={() => useEditor.setState({ snap: !snap })}><Magnet /></IconButton>
        <IconButton label="Magnetic main track: closes gaps by itself" active={magnetic} onClick={() => { useEditor.setState({ magnetic: !magnetic }); if (!magnetic) edit((d) => void (d.tracks = [...d.tracks])); }}><AudioLines className="rotate-90" /></IconButton>
        <IconButton label="Zoom timeline out" onClick={() => zoomAt(1 / 1.4)}><ZoomOut /></IconButton>
        <input type="range" aria-label="Timeline zoom" className="slider hidden !w-24 shrink-0 lg:block" min={Math.log(2)} max={Math.log(600)} step={0.01} value={Math.log(pps)} onChange={(e) => zoomAt(Math.exp(+e.target.value) / pps)} style={{ "--b": `${((Math.log(pps) - Math.log(2)) / Math.log(300)) * 100}%` } as any} />
        <IconButton label="Zoom timeline in" onClick={() => zoomAt(1.4)}><ZoomIn /></IconButton>
        <IconButton label="Fit whole project" onClick={fitTimeline}><Maximize2 /></IconButton>
      </div>
      <div id="timeline-scroll" ref={scroll} className="relative min-h-0 flex-1 overflow-auto" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <div className="relative" style={{ width: width + HEAD, minHeight: "100%" }}>
          <div className="sticky top-0 z-10 flex bg-panel" style={{ height: RULER }}>
            <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-panel" style={{ width: HEAD }}><AddTrack /></div>
            <div className="relative flex-1 cursor-pointer touch-none border-b border-line" onPointerDown={scrub}><Ruler pps={pps} view={view} fps={doc.fps} /></div>
          </div>
          <Drop show={!!drag} active={drag?.row === "new"} />
          {rows.map((tr) => (
            <div key={tr.id} className="flex border-b border-line/60" style={{ height: rowH(tr) }}>
              <TrackHead tr={tr} />
              <div data-track={tr.id} className={cx("relative flex-1", tr.locked && "opacity-60", tr.hidden && "opacity-40", drag?.row === tr.id && "bg-raised/60")}
                onPointerDown={(e) => { if (e.target === e.currentTarget) select(null), scrub(e); }}>
                {tr.clips.map((c) => (
                  <ClipView key={c.id} c={c} tr={tr} pps={pps} view={view} selected={sel.includes(c.id)} ghost={drag?.id === c.id} onGrab={grab} />
                ))}
                {drag && drag.row === tr.id && <GhostBox at={drag.start} id={drag.id} pps={pps} h={rowH(tr)} />}
              </div>
            </div>
          ))}
          {!dur && <p className="pointer-events-none sticky left-0 flex h-20 items-center justify-center text-muted" style={{ width: view.width }}>Drop video, pictures or music here to start</p>}
          {drag?.snapAt !== undefined && <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-white/80" style={{ left: HEAD + drag.snapAt * pps }} />}
          <Playhead />
        </div>
      </div>
    </section>
  );
}

const Drop = ({ show, active }: { show: boolean; active: boolean }) => (show ? <div data-track="new" className={cx("grid h-6 place-items-center text-[11px]", active ? "bg-accent text-accent-ink" : "bg-raised text-muted")}>New track</div> : null);
const GhostBox = ({ at, id, pps, h }: { at: number; id: string; pps: number; h: number }) => {
  const c = findClip(useEditor.getState().doc, id)?.c;
  return c ? <div className="pointer-events-none absolute top-0.5 z-10 rounded-md border-2 border-accent bg-accent/25" style={{ left: at * pps, width: Math.max(4, c.duration * pps), height: h - 5 }} /> : null;
};

function Transport() {
  const playing = useEditor((s) => s.playing), fps = useEditor((s) => s.doc.fps), dur = useEditor((s) => docDuration(s.doc));
  const step = (n: number) => { player.current?.pause(); seek(snapToFrame(useEditor.getState().time, fps) + n / fps); };
  return (
    <div className="mx-auto flex items-center gap-0.5 px-3 max-[899px]:-order-1 max-[899px]:pl-0">
      <IconButton label="Go to start (Home)" onClick={() => seek(0)}><ChevronFirst /></IconButton>
      <IconButton label="Back one frame (Left arrow)" onClick={() => step(-1)}><StepBack /></IconButton>
      <button type="button" aria-label={playing ? "Pause" : "Play"} title="Play or pause (Space)" onClick={() => (playing ? player.current?.pause() : player.current?.play())} className="mx-1 grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink hover:brightness-105">
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <IconButton label="Forward one frame (Right arrow)" onClick={() => step(1)}><StepForward /></IconButton>
      <IconButton label="Go to end (End)" onClick={() => seek(dur)}><ChevronLast /></IconButton>
      <Clock fps={fps} dur={dur} />
    </div>
  );
}
function Clock({ fps, dur }: { fps: number; dur: number }) {
  const t = useEditor((s) => timecode(s.time, fps));
  return <span className="ml-2 whitespace-nowrap font-mono text-[12px]"><span data-testid="timecode">{t}</span><span className="text-muted"> / {timecode(dur, fps)}</span></span>;
}

function Playhead() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const put = () => { const { time, pps } = useEditor.getState(); if (ref.current) ref.current.style.transform = `translateX(${HEAD + time * pps}px)`; };
    put();
    return useEditor.subscribe(put);
  }, []);
  return <div ref={ref} className="pointer-events-none absolute inset-y-0 left-0 z-10 w-px bg-accent"><div className="sticky top-0 -ml-[5px] h-3.5 w-[11px] rounded-b-md bg-accent" /></div>;
}

function Ruler({ pps, view, fps }: { pps: number; view: { left: number; width: number }; fps: number }) {
  const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600], step = steps.find((s) => s * pps >= 62) ?? 600;
  const first = Math.floor(view.left / pps / step), n = Math.ceil((view.width + 400) / pps / step);
  return <>{Array.from({ length: n + 1 }, (_, i) => { const t = (first + i) * step, whole = Math.abs(t - Math.round(t)) < 1e-6; return (
    <span key={i} className="pointer-events-none absolute bottom-0 h-full border-l border-line pl-1 pt-1 font-mono text-[10px] text-muted" style={{ left: t * pps }}>{step >= 0.5 ? (whole ? `${Math.floor(t / 60)}:${String(Math.round(t) % 60).padStart(2, "0")}` : "") : timecode(t, fps).slice(3)}</span>
  ); })}</>;
}

function AddTrack() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative h-full" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex h-full w-full items-center gap-1 px-2 text-[12px] text-muted hover:text-ink"><Plus className="size-3.5" />Track</button>
      {open && <div className="absolute left-1 top-full z-30 w-32 rounded-lg border border-line bg-raised p-1 shadow-xl">
        {(["visual", "text", "audio"] as const).map((k) => <button key={k} type="button" className="block w-full rounded px-2 py-1.5 text-left text-[13px] hover:bg-hover" onClick={() => (edit((d) => void addTrack(d, k)), setOpen(false))}>{{ visual: "Video or image", text: "Text", audio: "Audio" }[k]}</button>)}
      </div>}
    </div>
  );
}

const TrackHead = memo(function TrackHead({ tr }: { tr: Track }) {
  const flip = (k: "hidden" | "muted" | "locked") => edit((d) => { const t = d.tracks.find((t) => t.id === tr.id)!; t[k] = !t[k]; });
  const B = "!size-6 [&_svg]:!size-3.5";
  return (
    <div className="group sticky left-0 z-10 flex shrink-0 items-center gap-0 border-r border-line bg-panel pl-2 pr-0.5" style={{ width: HEAD }}>
      <span className="flex-1 truncate text-[12px] text-muted" title={tr.name}>{tr.name}</span>
      {!tr.clips.length ? <IconButton label="Remove empty track" className={B} onClick={() => edit((d) => void (d.tracks = d.tracks.filter((t) => t.id !== tr.id)))}><Trash2 /></IconButton>
        : tr.kind === "audio" ? null : <IconButton label={tr.hidden ? "Show track" : "Hide track"} className={B} onClick={() => flip("hidden")}>{tr.hidden ? <EyeOff /> : <Eye />}</IconButton>}
      {tr.kind !== "text" && <IconButton label={tr.muted ? "Unmute track" : "Mute track"} className={B} onClick={() => flip("muted")}>{tr.muted ? <VolumeX /> : <Volume2 />}</IconButton>}
      {<IconButton label={tr.locked ? "Unlock track" : "Lock track"} className={B} onClick={() => flip("locked")}>{tr.locked ? <Lock /> : <LockOpen />}</IconButton>}
    </div>
  );
});

type CV = { c: Clip; tr: Track; pps: number; view: { left: number; width: number }; selected: boolean; ghost: boolean; onGrab: (e: PE, c: Clip, tr: Track, m: "move" | "start" | "end") => void };
const ClipView = memo(function ClipView({ c, tr, pps, view, selected, ghost, onGrab }: CV) {
  const x = c.start * pps, w = Math.max(3, c.duration * pps), h = rowH(tr) - 5;
  if (x > view.left + view.width + 400 || x + w < view.left - 200) return null;
  const keys = [...new Set(Object.values(c.keys ?? {}).flatMap((k) => k.map((v) => Math.round(v.t * 1000) / 1000)))];
  return (
    <div role="button" tabIndex={0} aria-label={`${c.name}, ${c.type} clip`} aria-pressed={selected} data-clip={c.id} title={c.name}
      onPointerDown={(e) => onGrab(e, c, tr, "move")} onKeyDown={(e) => e.key === "Enter" && select(c.id)}
      className={cx("absolute top-0.5 touch-none overflow-hidden rounded-md border text-white", TONE[c.type], selected && "!border-accent ring-1 ring-accent", ghost && "opacity-40")} style={{ left: x, width: w, height: h }}>
      {(c.type === "video" || c.type === "image" || c.type === "audio") && <ClipArt c={c} pps={pps} h={h} from={Math.max(0, view.left - 200 - x)} to={Math.min(w, view.left + view.width + 400 - x)} />}
      <span className="pointer-events-none absolute left-2 top-0.5 max-w-[calc(100%-16px)] truncate rounded bg-black/45 px-1 text-[10.5px] leading-4">{c.name}{c.freeze ? "" : (c.speed ?? 1) !== 1 ? ` · ${c.speed}×` : ""}</span>
      {c.transIn && <span title={`Transition: ${c.transIn.type}`} className="pointer-events-none absolute bottom-0 left-0 h-3 bg-accent/85 [clip-path:polygon(0_0,100%_100%,0_100%)]" style={{ width: Math.max(10, c.transIn.duration * pps) }} />}
      {c.transOut && <span title={`Transition out: ${c.transOut.type}`} className="pointer-events-none absolute bottom-0 right-0 h-3 bg-accent/85 [clip-path:polygon(100%_0,100%_100%,0_100%)]" style={{ width: Math.max(10, c.transOut.duration * pps) }} />}
      {keys.map((t) => <span key={t} className="pointer-events-none absolute bottom-0.5 size-1.5 -translate-x-1/2 rotate-45 bg-white" style={{ left: t * pps }} />)}
      {!tr.locked && w > 14 && (["start", "end"] as const).map((m) => <span key={m} onPointerDown={(e) => onGrab(e, c, tr, m)} className={cx("absolute inset-y-0 w-2 cursor-ew-resize touch-none", m === "start" ? "left-0" : "right-0", selected && "bg-accent")} />)}
    </div>
  );
});

const strips = new Map<string, Promise<HTMLImageElement | null>>(), waves = new Map<string, Promise<number[] | null>>();
const strip = (id: string, v: string) => strips.get(id) ?? (strips.set(id, new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = fileUrl({ id }, v); })), strips.get(id)!);
export const peaksOf = (id: string) => waves.get(id) ?? (waves.set(id, fetch(fileUrl({ id }, "peaks")).then((r) => (r.ok ? r.json() : null)).catch(() => null)), waves.get(id)!);

/** Filmstrip and waveform, drawn only for the part of the clip that is on screen. */
function ClipArt({ c, pps, h, from, to }: { c: Clip; pps: number; h: number; from: number; to: number }) {
  const ref = useRef<HTMLCanvasElement>(null), a = useLibrary((s) => s.assets.get(c.assetId ?? "")), w = Math.max(0, Math.ceil(to - from));
  useEffect(() => {
    if (!a || a.status !== "ready" || !w) return;
    let off = false;
    (async () => {
      const img = c.type === "audio" ? null : await strip(a.id, c.type === "video" ? "strip" : "poster"), peaks = a.hasAudio && canSound(c) ? await peaksOf(a.id) : null, el = ref.current;
      if (off || !el) return;
      const dpr = Math.min(2, devicePixelRatio), ctx = el.getContext("2d")!, sp = speedOf(c), dur = a.duration ?? 1;
      (el.width = w * dpr), (el.height = h * dpr);
      ctx.scale(dpr, dpr);
      const src = (x: number) => (c.in ?? 0) + ((from + x) / pps) * sp, wave = c.type === "audio" ? h : 16;
      if (img) {
        const n = c.type === "video" ? Math.max(1, Math.min(60, Math.ceil(dur))) : 1, tw = img.naturalWidth / n, dw = (tw / img.naturalHeight) * h;
        for (let x = -(from % dw); x < w; x += dw) ctx.drawImage(img, Math.min(n - 1, Math.max(0, Math.floor((src(x + dw / 2) / dur) * n))) * tw, 0, tw, img.naturalHeight, x, 0, dw, h);
      }
      if (peaks) {
        if (img) (ctx.fillStyle = "rgba(0,0,0,.5)"), ctx.fillRect(0, h - wave, w, wave);
        ctx.fillStyle = c.type === "audio" ? "#8fe3b2" : "#bfe9ee";
        const vol = Math.min(1.5, c.volume ?? 1);
        for (let x = 0; x < w; x += 2) {
          const i0 = Math.floor(src(x) * 50), i1 = Math.max(i0 + 1, Math.floor(src(x + 2) * 50));
          let m = 0;
          for (let i = i0; i < i1; i++) m = Math.max(m, peaks[i] ?? 0);
          let g = vol;
          const t = (from + x) / pps;
          if (c.fadeIn) g *= Math.min(1, t / c.fadeIn);
          if (c.fadeOut) g *= Math.min(1, Math.max(0, (c.duration - t) / c.fadeOut));
          const bar = Math.max(1, Math.min(1, (m / 100) * g) * (wave - 4));
          ctx.fillRect(x, h - bar - (c.type === "audio" ? (wave - bar) / 2 : 1), 1.3, bar);
        }
      }
    })();
    return () => void (off = true);
  }, [a, c.type, c.in, c.speed, c.freeze, c.volume, c.fadeIn, c.fadeOut, c.muted, c.duration, pps, h, from, w]);
  return <canvas ref={ref} className="pointer-events-none absolute top-0" style={{ left: from, width: w, height: h }} />;
}
