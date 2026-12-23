"use client";
import { ImagePlus, Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import { useLibrary } from "@/lib/library";
import { SLOT } from "@/lib/templates";
import { findHealSource, ctx2d, makeCanvas } from "@/engine/draw";
import { addClip, findClip, isPhoto, assetClip, replaceMedia } from "@/engine/ops";
import { activeClips } from "@/engine/render";
import type { Clip, Doc } from "@/engine/schema";
import { fontString } from "@/engine/text";
import { applyCrop, cropCanvas, drawLayer, fitText, hits, norm, rotate, scaleText, toBox, uncropped } from "./geometry";
import { edit, editClip, ensurePlayer, player, select, setProp, settle, useEditor, useLive } from "./store";
import { IconButton, cx } from "@/components/ui";

const PAD = 28;

export function Stage() {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }), [zoom, setZoom] = useState(1), [over, setOver] = useState(false);
  const { width: W, height: H } = useEditor((s) => s.doc), transparent = useEditor((s) => s.doc.background.type === "none");
  const fit = Math.max(0.01, Math.min((size.w - PAD * 2) / W, (size.h - PAD * 2) / H)), f = fit * zoom;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current!);
    ensurePlayer().attach(canvas.current);
    return () => (ro.disconnect(), player.current?.attach(null));
  }, []);
  useEffect(() => {
    const dpr = Math.min(2, devicePixelRatio || 1), cap = isPhoto(useEditor.getState().doc) ? 2400 : 1280;
    if (size.w) ensurePlayer().setScale(Math.min(1, f * dpr, cap / Math.max(W, H)));
  }, [f, W, H, size.w]);
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(12, Math.max(0.25, z * Math.exp(-e.deltaY * 0.004))));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const id = e.dataTransfer.getData("application/x-asset"), lib = useLibrary.getState();
    const list = id ? [lib.assets.get(id)!] : await lib.add(e.dataTransfer.files), r = canvas.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) / f, y = (e.clientY - r.top) / f;
    for (const a of list) if (a?.status === "ready" && a.kind !== "lut") edit((d) => {
      const c = assetClip(d, a, useEditor.getState().time);
      if (id && isPhoto(d) && d.tracks.length) (c.w *= 0.5), (c.h *= 0.5), (c.x = x), (c.y = y);
      addClip(d, c);
    });
  };

  return (
    <div className="relative min-h-0 min-w-0 flex-1 bg-[#0c0c0e]">
      <div ref={box} className="absolute inset-0 overflow-auto" onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <div className="grid place-items-center" style={{ minWidth: W * f + PAD * 2, minHeight: H * f + PAD * 2, width: "100%", height: "100%" }} onPointerDown={(e) => e.target === e.currentTarget && select(null)}>
          <div className="relative" style={{ width: W * f, height: H * f }}>
            <canvas ref={canvas} role="img" aria-label="Preview" className={cx("absolute inset-0 size-full shadow-[0_0_0_1px_#2c2c31]", transparent && "checker")} />
            <Overlay f={f} canvas={canvas} />
          </div>
        </div>
      </div>
      {over && <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-black/50 text-base font-semibold">Drop to add</div>}
      <div className="absolute bottom-3 right-3 flex items-center rounded-lg border border-line bg-panel/90 p-0.5">
        <IconButton label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}><Minus /></IconButton>
        <span className="w-11 text-center font-mono text-[11.5px] text-muted">{Math.round(f * 100)}%</span>
        <IconButton label="Zoom in" onClick={() => setZoom((z) => Math.min(12, z * 1.25))}><Plus /></IconButton>
        <IconButton label="Fit to view" onClick={() => setZoom(1)}><Maximize /></IconButton>
      </div>
    </div>
  );
}

type Drag =
  | { kind: "move"; x: number; y: number; from: Map<string, { x: number; y: number }>; box: Clip; moved?: boolean }
  | { kind: "size"; hx: number; hy: number; clip: Clip; from: Clip }
  | { kind: "turn"; clip: Clip }
  | { kind: "stroke"; id: string; pts: number[]; list: "strokes" | "eraser" }
  | { kind: "spot"; id: string; last: [number, number] }
  | { kind: "crop"; hx: number; hy: number; x: number; y: number; from: { l: number; t: number; r: number; b: number } };

const toHex = (n: number) => n.toString(16).padStart(2, "0");

function Overlay({ f, canvas }: { f: number; canvas: React.RefObject<HTMLCanvasElement | null> }) {
  const doc = useEditor((s) => s.doc), sel = useEditor((s) => s.sel), tool = useEditor((s) => s.tool), brush = useEditor((s) => s.brush), crop = useEditor((s) => s.crop);
  const playing = useEditor((s) => s.playing), editing = useEditor((s) => s.editingText), pick = useEditor((s) => s.onPick);
  const outer = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({}), [cursor, setCursor] = useState<[number, number] | null>(null);
  const painting = ["brush", "erase", "heal", "redeye", "whiten"].includes(tool);

  const point = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const r = root.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / f, (e.clientY - r.top) / f];
  }, [f]);

  const visible = () => {
    const { doc, time } = useEditor.getState(), out: { clip: Clip; locked?: boolean }[] = [];
    for (const tr of doc.tracks) if (!tr.hidden && tr.kind !== "audio") for (const a of activeClips(doc, tr, time)) out.push({ clip: a.clip, locked: tr.locked });
    return out.reverse();
  };

  const begin = (e: PE, d: Drag) => {
    e.stopPropagation();
    outer.current!.setPointerCapture(e.pointerId);
    drag.current = d;
    settle();
  };

  const down = (e: PE) => {
    if (e.button !== 0) return;
    const [x, y] = point(e), s = useEditor.getState();
    if (pick) {
      const c = canvas.current!, d = c.getContext("2d")!.getImageData(Math.floor((x / doc.width) * c.width), Math.floor((y / doc.height) * c.height), 1, 1).data;
      pick(`#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`);
      useEditor.setState({ onPick: null });
      return;
    }
    if (crop) return;
    if (tool === "brush" || tool === "erase") {
      const cur = findClip(doc, sel.at(-1) ?? "");
      let target = cur && !cur.tr.locked ? cur.c : null, list: "strokes" | "eraser" = "strokes";
      if (tool === "erase") {
        target ??= visible().find((v) => !v.locked && hits(v.clip, x, y))?.clip ?? null;
        if (!target || target.type === "video") return;
        if (target.type !== "draw") list = "eraser";
      } else if (target?.type !== "draw") {
        const n = drawLayer(doc, s.time, 5);
        edit((d) => addClip(d, n));
        target = n;
      }
      select(target.id);
      const p = toBox(target, x, y), id = target.id;
      begin(e, { kind: "stroke", id, pts: [...p], list });
      editClip(id, (c) => void (c[list] ??= []).push({ pts: [...p], size: brush.size, color: brush.color, ...(tool === "erase" && list === "strokes" ? { erase: true } : {}), ...(brush.soft ? { soft: brush.soft } : {}) }), "!stroke");
      return;
    }
    if (painting) {
      const cur = findClip(doc, sel.at(-1) ?? "")?.c, target = cur?.type === "image" && hits(cur, x, y) ? cur : visible().find((v) => !v.locked && v.clip.type === "image" && hits(v.clip, x, y))?.clip;
      if (!target) return;
      select(target.id);
      begin(e, { kind: "spot", id: target.id, last: [x, y] });
      spot(target, x, y);
      return;
    }
    const all = visible().filter((v) => !v.locked && hits(v.clip, x, y, v.clip.h * f < 12 ? 8 / f : 0));
    const hit = all.find((v) => sel.includes(v.clip.id)) ?? all[0];
    if (!hit) return select(null);
    if (e.shiftKey) return select(hit.clip.id, true);
    if (!sel.includes(hit.clip.id)) select(hit.clip.id);
    const ids = useEditor.getState().sel, live = visible().filter((v) => ids.includes(v.clip.id));
    begin(e, { kind: "move", x, y, from: new Map(live.map((v) => [v.clip.id, { x: v.clip.x, y: v.clip.y }])), box: hit.clip });
  };

  const spot = (c: Clip, x: number, y: number) => {
    const k = c.crop ?? { l: 0, t: 0, r: 0, b: 0 }, [bx, by] = toBox(c, x, y);
    if (bx < 0 || by < 0 || bx > 1 || by > 1) return;
    const sx = k.l + bx * (1 - k.l - k.r), sy = k.t + by * (1 - k.t - k.b), r = (brush.size / 2 / c.w) * (1 - k.l - k.r);
    let src = {};
    if (tool === "heal") {
      const pic = player.current?.image(c.assetId!);
      if (!pic) return;
      const s = Math.min(1, 1200 / pic.width), t = makeCanvas(pic.width * s, pic.height * s), ctx = ctx2d(t, { willReadFrequently: true });
      ctx.drawImage(pic.image, 0, 0, t.width, t.height);
      src = findHealSource(ctx, sx, sy, r);
    }
    editClip(c.id, (d) => void (d.spots ??= []).push({ kind: tool as "heal", x: sx, y: sy, r, ...src }), "!spot");
  };

  const move = (e: PE) => {
    const [x, y] = point(e), d = drag.current;
    if (painting) setCursor([x, y]);
    if (!d) return;
    if (d.kind === "move") {
      let dx = x - d.x, dy = y - d.y;
      const g: typeof guides = {}, tol = 6 / f, b = d.box;
      if (useEditor.getState().snap && !e.altKey) {
        const flat = !((b.rotation ?? 0) % 180), hw = flat ? b.w / 2 : 0, hh = flat ? b.h / 2 : 0;
        for (const [p, line] of [[b.x, doc.width / 2], [b.x - hw, 0], [b.x + hw, doc.width]]) if (Math.abs(p + dx - line) < tol) { dx = line - p; g.x = line; break; }
        for (const [p, line] of [[b.y, doc.height / 2], [b.y - hh, 0], [b.y + hh, doc.height]]) if (Math.abs(p + dy - line) < tol) { dy = line - p; g.y = line; break; }
      }
      setGuides(g);
      if (d.moved ||= Math.hypot(x - d.x, y - d.y) * f > 2) edit((doc) => d.from.forEach((p, id) => { const c = findClip(doc, id)?.c; if (c) setProp(c, "x", p.x + dx), setProp(c, "y", p.y + dy); }), "!move");
    } else if (d.kind === "size") {
      const { from, hx, hy, clip } = d, [px, py] = rotate(x - from.x, y - from.y, -(from.rotation ?? 0));
      const corner = hx !== 0 && hy !== 0, free = from.type === "shape" && e.shiftKey;
      // The opposite side stays where it is.
      let w = hx ? Math.max(4, px * hx + from.w / 2) : from.w, h = hy ? Math.max(4, py * hy + from.h / 2) : from.h;
      if (corner && !free) { const k = Math.max(w / from.w, h / from.h); (w = from.w * k), (h = from.h * k); }
      const [ox, oy] = rotate(((w - from.w) / 2) * hx, ((h - from.h) / 2) * hy, from.rotation);
      editClip(clip.id, (c) => {
        if (c.keys?.scale?.length && corner) setProp(c, "scale", w / c.w);
        else if (c.text) {
          if (corner) scaleText(c, w / c.w);
          c.w = w;
          fitText(c);
          if (corner) c.h = h;
        } else (c.w = w), (c.h = h);
        setProp(c, "x", from.x + ox), setProp(c, "y", from.y + (c.text && !corner ? 0 : oy));
      }, "!size");
    } else if (d.kind === "turn") {
      let a = norm((Math.atan2(y - d.clip.y, x - d.clip.x) * 180) / Math.PI + 90);
      const near = Math.round(a / (e.shiftKey ? 15 : 90)) * (e.shiftKey ? 15 : 90);
      if (e.shiftKey || Math.abs(a - near) < 3) a = norm(near);
      editClip(d.clip.id, (c) => setProp(c, "rotation", Math.round(a * 10) / 10), "!turn");
    } else if (d.kind === "stroke") {
      const c = findClip(useEditor.getState().doc, d.id)?.c;
      if (!c) return;
      for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
        const p = toBox(c, ...point(ev)), n = d.pts.length;
        if (Math.hypot((p[0] - d.pts[n - 2]) * c.w, (p[1] - d.pts[n - 1]) * c.h) * f > 1.5 && n < 40000) d.pts.push(Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5);
      }
      editClip(d.id, (c) => { const l = c[d.list]!; l[l.length - 1].pts = d.pts.slice(); }, "!stroke");
    } else if (d.kind === "spot") {
      if (Math.hypot(x - d.last[0], y - d.last[1]) > brush.size * 0.4) {
        d.last = [x, y];
        const c = findClip(useEditor.getState().doc, d.id)?.c;
        if (c) spot(c, x, y);
      }
    } else if (d.kind === "crop") cropMove(d, x, y);
  };

  const cropMove = (d: Extract<Drag, { kind: "crop" }>, x: number, y: number) => {
    const cr = useEditor.getState().crop!, c = findClip(doc, cr.id)!.c, full = uncropped(c);
    let [dx, dy] = rotate(x - d.x, y - d.y, -(c.rotation ?? 0));
    if (c.flipH) dx = -dx;
    if (c.flipV) dy = -dy;
    (dx /= full.w), (dy /= full.h);
    const o = d.from, min = 0.03, cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
    let { l, t, r, b } = o;
    if (!d.hx && !d.hy) {
      dx = cl(dx, -o.l, o.r), (dy = cl(dy, -o.t, o.b));
      (l += dx), (r -= dx), (t += dy), (b -= dy);
    } else {
      if (d.hx < 0) l = cl(o.l + dx, 0, 1 - o.r - min);
      if (d.hx > 0) r = cl(o.r - dx, 0, 1 - o.l - min);
      if (d.hy < 0) t = cl(o.t + dy, 0, 1 - o.b - min);
      if (d.hy > 0) b = cl(o.b - dy, 0, 1 - o.t - min);
      if (cr.ratio) {
        const want = (cr.ratio * full.h) / full.w; // width fraction per height fraction
        let w = 1 - l - r, h = 1 - t - b;
        if (d.hx && (!d.hy || w / h > want)) h = w / want;
        else w = h * want;
        const maxW = d.hx < 0 ? 1 - r : 1 - l, maxH = d.hy < 0 ? 1 - b : 1 - t, k = Math.min(1, maxW / w, maxH / h);
        (w *= k), (h *= k);
        if (d.hx < 0) l = 1 - r - w; else r = 1 - l - w;
        if (d.hy < 0) t = 1 - b - h; else b = 1 - t - h;
      }
    }
    useEditor.setState({ crop: { ...cr, l: Math.max(0, l), t: Math.max(0, t), r: Math.max(0, r), b: Math.max(0, b) } });
  };

  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    setGuides({});
    settle();
  };

  const dbl = (e: React.MouseEvent) => {
    if (tool !== "select" || crop) return;
    const [x, y] = point(e), hit = visible().find((v) => !v.locked && v.clip.type === "text" && hits(v.clip, x, y));
    if (hit) select(hit.clip.id), useEditor.setState({ editingText: hit.clip.id });
  };

  const shown = sel.map((id) => findClip(doc, id)).filter((x): x is NonNullable<typeof x> => !!x && x.tr.kind !== "audio" && !x.tr.hidden);
  return (
    <div ref={outer} className={cx("absolute inset-[-28px] touch-none", (painting || pick) && "cursor-crosshair")}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setCursor(null)} onDoubleClick={dbl}>
      <div ref={root} className="pointer-events-none absolute" style={{ inset: PAD }}>
        {guides.x !== undefined && <div className="absolute inset-y-0 w-px bg-accent" style={{ left: guides.x * f }} />}
        {guides.y !== undefined && <div className="absolute inset-x-0 h-px bg-accent" style={{ top: guides.y * f }} />}
        {!playing && !painting && !crop && shown.map(({ c, tr }) => <Frame key={c.id} clip={c} f={f} solo={shown.length === 1 && !tr.locked && editing !== c.id} begin={begin} />)}
        {!playing && tool === "select" && !crop && <Slots f={f} />}
        {crop && <CropFrame f={f} begin={begin} point={point} />}
        {editing && <TextEditor id={editing} f={f} />}
        {painting && cursor && <div className="absolute rounded-full border border-white mix-blend-difference" style={{ width: brush.size * f, height: brush.size * f, left: (cursor[0] - brush.size / 2) * f, top: (cursor[1] - brush.size / 2) * f }} />}
      </div>
    </div>
  );
}

const HANDLES: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
const cursorFor = (hx: number, hy: number, rot = 0) => ["ew", "nwse", "ns", "nesw"][Math.round((((Math.atan2(hy, hx) * 180) / Math.PI + rot + 360) % 180) / 45) % 4] + "-resize";

function Frame({ clip, f, solo, begin }: { clip: Clip; f: number; solo: boolean; begin: (e: PE, d: Drag) => void }) {
  const c = useLive(clip), time = useEditor((s) => s.time);
  if (time < clip.start - 1e-3 || time > clip.start + clip.duration + 1e-3) return null;
  const sides = c.type === "shape" || c.type === "draw" ? HANDLES : c.type === "text" ? HANDLES.filter(([, y], i) => i < 4 || y === 0) : HANDLES.slice(0, 4);
  return (
    <div className="absolute border-[1.5px] border-accent" style={{ width: c.w * f, height: c.h * f, left: (c.x - c.w / 2) * f, top: (c.y - c.h / 2) * f, transform: `rotate(${c.rotation ?? 0}deg)` }}>
      {solo && sides.map(([x, y]) => (
        <div key={`${x}${y}`} onPointerDown={(e) => begin(e, { kind: "size", hx: x, hy: y, clip, from: c })}
          className="pointer-events-auto absolute grid size-6 -translate-1/2 place-items-center" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: cursorFor(x, y, c.rotation) }}>
          <span className={cx("border border-black/50 bg-white", x && y ? "size-2.5 rounded-full" : x ? "h-4 w-1.5 rounded-full" : "h-1.5 w-4 rounded-full")} />
        </div>
      ))}
      {solo && (
        <div onPointerDown={(e) => begin(e, { kind: "turn", clip: c })} className="pointer-events-auto absolute left-1/2 top-full grid size-7 -translate-x-1/2 translate-y-1 cursor-grab place-items-center" title="Rotate. Hold Shift for 15° steps">
          <span className="size-3 rounded-full border-2 border-accent bg-black" />
        </div>
      )}
    </div>
  );
}

/** Buttons over template placeholders. They are part of the editor, so they never show up in an export. */
function Slots({ f }: { f: number }) {
  const doc = useEditor((s) => s.doc), time = useEditor((s) => s.time), file = useRef<HTMLInputElement>(null), [id, setId] = useState(""), [busy, setBusy] = useState("");
  const list = doc.tracks.flatMap((t) => (t.hidden || t.locked ? [] : t.clips.filter((c) => c.name === SLOT && c.shape && time >= c.start && time < c.start + c.duration)));
  if (!list.length && !busy) return null;
  return <>
    <input ref={file} type="file" hidden accept={isPhoto(doc) ? "image/*" : "image/*,video/*"} onChange={async (e) => {
      const files = [...e.target.files!], to = id;
      e.target.value = "";
      setBusy(to);
      const [a] = await useLibrary.getState().add(files);
      if (a?.status === "ready") editClip(to, (c) => replaceMedia(c, a));
      setBusy("");
    }} />
    {list.map((c) => <button key={c.id} type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => { select(c.id); setId(c.id); file.current!.click(); }} className="pointer-events-auto absolute flex h-8 -translate-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-black/70 px-3 text-[12.5px] font-medium text-white hover:bg-black" style={{ left: c.x * f, top: c.y * f }}><ImagePlus className="size-4" />{busy === c.id ? "Uploading" : "Add your photo"}</button>)}
  </>;
}

function CropFrame({ f, begin, point }: { f: number; begin: (e: PE, d: Drag) => void; point: (e: PE) => [number, number] }) {
  const crop = useEditor((s) => s.crop)!, clip = useEditor((s) => findClip(s.doc, crop.id)?.c);
  if (!clip) return null;
  const c = uncropped(clip), from = { l: crop.l, t: crop.t, r: crop.r, b: crop.b };
  const start = (hx: number, hy: number) => (e: PE) => { const [x, y] = point(e); begin(e, { kind: "crop", hx, hy, x, y, from }); };
  return (
    <div className="absolute" style={{ width: c.w * f, height: c.h * f, left: (c.x - c.w / 2) * f, top: (c.y - c.h / 2) * f, transform: `rotate(${c.rotation ?? 0}deg) scale(${c.flipH ? -1 : 1}, ${c.flipV ? -1 : 1})`, clipPath: "inset(-14px)" }}>
      <div className="pointer-events-auto absolute cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] outline-[1.5px] outline-white" onPointerDown={start(0, 0)}
        style={{ left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, right: `${crop.r * 100}%`, bottom: `${crop.b * 100}%` }}>
        {[1, 2].map((i) => <div key={i}><div className="absolute inset-y-0 w-px bg-white/35" style={{ left: `${i * 33.33}%` }} /><div className="absolute inset-x-0 h-px bg-white/35" style={{ top: `${i * 33.33}%` }} /></div>)}
        {HANDLES.map(([x, y]) => <div key={`${x}${y}`} onPointerDown={start(x, y)} className="absolute grid size-7 -translate-1/2 place-items-center" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: cursorFor(x, y) }}><span className={cx("bg-white", x && y ? "size-3 rounded-sm" : x ? "h-5 w-1 rounded" : "h-1 w-5 rounded")} /></div>)}
      </div>
    </div>
  );
}

export function startCrop(c: Clip) {
  select(c.id);
  const k = c.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  useEditor.setState({ tool: "crop", crop: { id: c.id, l: k.l, t: k.t, r: k.r, b: k.b, ratio: null } });
}

export function endCrop(keep: boolean) {
  const { crop, doc } = useEditor.getState();
  useEditor.setState({ crop: null, tool: "select" });
  if (!crop || !keep) return;
  edit((d) => {
    const c = findClip(d, crop.id)!.c, full = uncropped(c);
    // In a photo, cropping the picture that fills the canvas crops the canvas too.
    const base = isPhoto(d) && !(c.rotation ?? 0) && c.w >= d.width - 2 && c.h >= d.height - 2 && Math.abs(full.x - d.width / 2) < full.w && d.tracks[0].clips[0] === c;
    applyCrop(c, crop);
    if (base) cropCanvas(d, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h);
  });
}

/** Changes the crop box to a fixed shape, as large as fits. */
export function cropRatio(ratio: number | null) {
  const { crop, doc } = useEditor.getState();
  if (!crop) return;
  if (!ratio) return useEditor.setState({ crop: { ...crop, ratio } });
  const full = uncropped(findClip(doc, crop.id)!.c), k = full.w / full.h / ratio, w = Math.min(1, 1 / k), h = Math.min(1, k);
  useEditor.setState({ crop: { ...crop, ratio, l: (1 - w) / 2, r: (1 - w) / 2, t: (1 - h) / 2, b: (1 - h) / 2 } });
}

/** The document as the preview should draw it: a clip being cropped shows in full. */
export function usePreviewDoc(): Doc {
  const doc = useEditor((s) => s.doc), id = useEditor((s) => s.crop?.id);
  return useMemo(() => (id ? { ...doc, tracks: doc.tracks.map((t) => (t.clips.some((c) => c.id === id) ? { ...t, clips: t.clips.map((c) => (c.id === id ? uncropped(c) : c)) } : t)) } : doc), [doc, id]);
}

function TextEditor({ id, f }: { id: string; f: number }) {
  const clip = useEditor((s) => findClip(s.doc, id)?.c), ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    player.current?.setSkip(id);
    ref.current?.focus();
    ref.current?.select();
    return () => player.current?.setSkip(undefined);
  }, [id]);
  if (!clip?.text) return null;
  const s = clip.text, done = () => (settle(), useEditor.setState({ editingText: null }));
  return (
    <textarea ref={ref} aria-label="Edit text" spellCheck={false} value={s.text} onBlur={done} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") done(); }}
      onChange={(e) => editClip(id, (c) => { c.text!.text = e.target.value; c.name = e.target.value.trim().slice(0, 60) || "Text"; fitText(c); }, "!text")}
      className="pointer-events-auto absolute resize-none overflow-hidden border-0 p-0 outline-[1.5px] outline-accent"
      style={{
        width: clip.w * f, height: clip.h * f, left: (clip.x - clip.w / 2) * f, top: (clip.y - clip.h / 2) * f, transform: `rotate(${clip.rotation ?? 0}deg)`,
        font: fontString(s, s.size * f), lineHeight: `${s.size * s.lineHeight * f}px`, letterSpacing: (s.spacing / 1000) * s.size * f, textAlign: s.align, color: s.color, background: s.bg ?? "transparent",
        padding: s.bg ? (s.bgPad ?? 0) * f : 0, textTransform: s.upper ? "uppercase" : "none", caretColor: "#ffb224",
      }} />
  );
}
