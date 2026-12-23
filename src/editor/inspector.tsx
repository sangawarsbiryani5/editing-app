"use client";
import { AlignCenter, AlignLeft, AlignRight, ChevronsDown, ChevronsUp, Crop, FlipHorizontal2, FlipVertical2, Italic, Link2Off, Pipette, RotateCw, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button, ColorInput, cx, IconButton, Segmented, Select, Slider, Toggle } from "@/components/ui";
import { COLOR, DETAIL, FILTERS, HUES, identityCurve, LIGHT, PERSPECTIVE, STYLIZE, curveTable } from "@/engine/adjust";
import { detachAudio, findClip, isPhoto, setSpeed } from "@/engine/ops";
import { BLENDS, MASKS, SHAPES, TEXT_ANIMS, type Clip, type Doc } from "@/engine/schema";
import { FONTS } from "@/engine/text";
import { clipEnd, speedOf } from "@/engine/timing";
import { api } from "@/lib/api";
import { useLibrary } from "@/lib/library";
import { toast } from "@/lib/toast";
import { FillEditor, KeyButton, PropSlider, Row, Section, Swatches } from "./controls";
import { fitText, rotateCanvas, straighten } from "./geometry";
import { cropRatio, endCrop, startCrop } from "./stage";
import { edit, editClip, editSel, seek, select, setProp, settle, useEditor, useLive, useSelected } from "./store";
import { CanvasSettings } from "./canvas-settings";
import { removeSelected } from "./timeline";

type Tab = "basic" | "color" | "effects" | "audio" | "speed" | "text" | "animate";
const LABEL: Record<Tab, string> = { text: "Text", basic: "Layout", color: "Colour", effects: "Effects", audio: "Audio", speed: "Speed", animate: "Animate" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1).replace(/-/g, " ");

export function Inspector() {
  const c = useSelected(), photo = useEditor((s) => isPhoto(s.doc)), crop = useEditor((s) => s.crop), locked = useEditor((s) => !!c && !!findClip(s.doc, c.id)?.tr.locked);
  const [chosen, setChosen] = useState<Partial<Record<Clip["type"], Tab>>>({}); // remembered for each kind of clip
  if (crop) return <CropPanel />;
  if (!c) return <div><PanelTitle title="Canvas" /><CanvasSettings /></div>;
  const pic = c.type === "video" || c.type === "image";
  const tabs: Tab[] = c.type === "audio" ? ["audio", "speed"] : [...(c.type === "text" ? ["text" as const] : []), "basic", ...(pic ? ["color" as const] : []), "effects", ...(c.type === "video" ? ["audio" as const, "speed" as const] : []), ...(photo ? [] : ["animate" as const])];
  const at = chosen[c.type] ?? tabs[0], setTab = (t: Tab) => setChosen({ ...chosen, [c.type]: t });
  return (
    <div>
      <PanelTitle title={c.name} onClose={() => select(null)} />
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line px-3 [scrollbar-width:none]">
        {tabs.map((t) => <button key={t} role="tab" type="button" aria-selected={at === t} onClick={() => setTab(t)} className={cx("-mb-px border-b-2 px-2 py-2 text-[13px] font-medium", at === t ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}>{LABEL[t]}</button>)}
      </div>
      {locked ? <p className="p-4 text-muted">This {photo ? "layer" : "track"} is locked. Unlock it to make changes.</p> : <div key={c.id}>
        {at === "basic" && <Layout c={c} photo={photo} />}
        {at === "text" && <TextPanel c={c} />}
        {at === "color" && <Color c={c} />}
        {at === "effects" && <Effects c={c} />}
        {at === "audio" && <Audio c={c} />}
        {at === "speed" && <Speed c={c} />}
        {at === "animate" && <Animate c={c} />}
        <div className="p-4"><Button look="danger" size="sm" className="w-full" onClick={() => removeSelected()}><Trash2 className="size-4" />Delete {photo ? "layer" : "clip"}</Button></div>
      </div>}
    </div>
  );
}

export const PanelTitle = ({ title, onClose }: { title: string; onClose?: () => void }) => (
  <div className="flex h-12 items-center justify-between pl-4 pr-2"><h2 className="truncate text-[14px] font-semibold">{title}</h2>{onClose && <IconButton label="Close" onClick={onClose}><X /></IconButton>}</div>
);

function CropPanel() {
  const crop = useEditor((s) => s.crop)!, doc = useEditor((s) => s.doc), c = findClip(doc, crop.id)?.c;
  const ratios: [string, number | null][] = [["Free", null], ["Canvas", doc.width / doc.height], ["1:1", 1], ["4:5", 0.8], ["9:16", 9 / 16], ["16:9", 16 / 9], ["4:3", 4 / 3], ["3:2", 1.5]];
  return (
    <div>
      <PanelTitle title="Crop" />
      <div className="space-y-5 px-4 pb-4">
        <div className="grid grid-cols-4 gap-1.5">{ratios.map(([l, r]) => <button key={l} type="button" aria-pressed={crop.ratio === r} onClick={() => cropRatio(r)} className={cx("rounded-md py-2 text-[12.5px]", crop.ratio === r ? "bg-accent font-semibold text-accent-ink" : "bg-raised hover:bg-hover")}>{l}</button>)}</div>
        {c && <Slider label="Straighten" value={Math.max(-45, Math.min(45, c.rotation ?? 0))} min={-45} max={45} step={0.1} unit="°" reset={0} onChange={(v) => editClip(c.id, (x) => straighten(x, v), "straighten")} onDone={settle} />}
        <p className="text-[13px] text-muted">Drag the corners or edges. Drag inside the box to move it.</p>
        <div className="flex gap-2"><Button className="flex-1" onClick={() => endCrop(false)}>Cancel</Button><Button look="primary" className="flex-1" onClick={() => endCrop(true)}>Apply crop</Button></div>
      </div>
    </div>
  );
}

function Num({ label, value, onChange, prop, c }: { label: string; value: number; onChange: (v: number) => void; prop?: string; c: Clip }) {
  const [t, setT] = useState<string | null>(null);
  const done = () => { if (t !== null && t.trim() && Number.isFinite(+t)) onChange(+t), settle(); setT(null); };
  return (
    <label className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-raised px-2 focus-within:border-accent">
      <span className="text-[12px] text-muted">{label}</span>
      <input inputMode="decimal" aria-label={label} className="w-full min-w-0 bg-transparent text-right font-mono text-[12px] focus:outline-none" value={t ?? Math.round(value)} onChange={(e) => setT(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      {prop && <KeyButton c={c} prop={prop} label={label} />}
    </label>
  );
}

function Layout({ c, photo }: { c: Clip; photo: boolean }) {
  const live = useLive(c), doc = useEditor((s) => s.doc), pic = c.type === "video" || c.type === "image";
  const place = (dx: number, dy: number) => editSel((x, d) => { setProp(x, "x", dx < 0 ? x.w / 2 : dx > 0 ? d.width - x.w / 2 : d.width / 2); setProp(x, "y", dy < 0 ? x.h / 2 : dy > 0 ? d.height - x.h / 2 : d.height / 2); });
  const fit = (cover: boolean) => editSel((x, d) => { const k = Math[cover ? "max" : "min"](d.width / x.w, d.height / x.h); Object.assign(x, { w: x.w * k, h: x.h * k, x: d.width / 2, y: d.height / 2 }); });
  const order = (up: boolean) => edit((d) => { const i = d.tracks.findIndex((t) => t.clips.some((x) => x.id === c.id)), [t] = d.tracks.splice(i, 1); up ? d.tracks.push(t) : d.tracks.splice(d.tracks.findIndex((q) => q.kind !== "audio"), 0, t); });
  const resize = (w: number, h: number) => editClip(c.id, (x) => { const kw = w / live.w, k = c.type === "text" ? kw : w !== live.w ? kw : h / live.h; if (k > 0) { if (x.text) { x.w *= k; fitText(x); } else (x.w *= k), (x.h *= k); } });
  return <>
    <Section title="Position and size">
      <div className="grid grid-cols-2 gap-1.5">
        <Num c={c} label="X" prop="x" value={live.x - doc.width / 2} onChange={(v) => editClip(c.id, (x) => setProp(x, "x", v + doc.width / 2))} />
        <Num c={c} label="Y" prop="y" value={live.y - doc.height / 2} onChange={(v) => editClip(c.id, (x) => setProp(x, "y", v + doc.height / 2))} />
        <Num c={c} label="W" value={live.w} onChange={(v) => resize(v, live.h)} />
        <Num c={c} label="H" value={live.h} onChange={(v) => resize(live.w, v)} />
      </div>
      {!photo && <Slider label="Scale" value={(live.w / c.w) * 100} min={5} max={400} unit="%" reset={100} extra={<KeyButton c={c} prop="scale" label="Scale" />} disabled={!c.keys?.scale?.length} onChange={(v) => editClip(c.id, (x) => setProp(x, "scale", v / 100), "scale")} onDone={settle} />}
      <PropSlider c={c} live={live} prop="rotation" label="Rotation" min={-180} max={180} unit="°" reset={0} />
      {pic && <Slider label="Straighten" value={Math.max(-45, Math.min(45, live.rotation ?? 0))} min={-45} max={45} step={0.1} unit="°" reset={0} onChange={(v) => editClip(c.id, (x) => straighten(x, v), "straighten")} onDone={settle} />}
      <PropSlider c={c} live={live} prop="opacity" label="Opacity" min={0} max={100} unit="%" reset={1} k={100} />
      <div className="flex flex-wrap gap-1">
        {pic && <Button size="sm" onClick={() => startCrop(c)}><Crop className="size-4" />Crop</Button>}
        {pic && <><Button size="sm" onClick={() => fit(false)}>Fit</Button><Button size="sm" onClick={() => fit(true)}>Fill</Button></>}
        <Button size="sm" onClick={() => place(0, 0)}>Centre</Button>
        <IconButton label="Flip left to right" active={!!c.flipH} onClick={() => editSel((x) => void (x.flipH = !x.flipH))}><FlipHorizontal2 /></IconButton>
        <IconButton label="Flip top to bottom" active={!!c.flipV} onClick={() => editSel((x) => void (x.flipV = !x.flipV))}><FlipVertical2 /></IconButton>
        <IconButton label="Rotate 90°" onClick={() => editSel((x) => setProp(x, "rotation", ((((x.rotation ?? 0) + 90 + 180) % 360) - 180)))}><RotateCw /></IconButton>
        <IconButton label="Bring to front" onClick={() => order(true)}><ChevronsUp /></IconButton>
        <IconButton label="Send to back" onClick={() => order(false)}><ChevronsDown /></IconButton>
      </div>
    </Section>
    {c.type === "shape" && <ShapePanel c={c} />}
    {c.type === "sticker" && <Section title="Sticker">
      <Row label="Colour"><ColorInput label="Sticker colour" value={c.sticker!.color} onChange={(v) => editSel((x) => x.sticker && void (x.sticker.color = v), "color")} onDone={settle} /></Row>
      <Swatches onPick={(v) => editSel((x) => x.sticker && void (x.sticker.color = v))} />
      <Slider label="Line weight" value={c.sticker!.weight ?? 2} min={0.5} max={4} step={0.1} reset={2} onChange={(v) => editSel((x) => x.sticker && void (x.sticker.weight = v), "weight")} onDone={settle} />
    </Section>}
    <Section title="Style">
      <Row label="Blend mode"><Select aria-label="Blend mode" value={c.blend ?? "source-over"} onChange={(e) => editSel((x) => void (x.blend = e.target.value as Clip["blend"]))}>{BLENDS.map((b) => <option key={b} value={b}>{b === "source-over" ? "Normal" : cap(b)}</option>)}</Select></Row>
      {pic && <Row label="Mask"><Select aria-label="Mask" value={c.mask ?? "none"} onChange={(e) => editSel((x) => void (x.mask = e.target.value as Clip["mask"]))}>{MASKS.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</Select></Row>}
      {pic && <Slider label="Corner radius" value={c.radius ?? 0} min={0} max={Math.round(Math.min(c.w, c.h) / 2)} reset={0} onChange={(v) => editSel((x) => void (x.radius = v || undefined), "radius")} onDone={settle} />}
      {pic && <><Slider label="Border" value={c.border?.width ?? 0} min={0} max={Math.round(Math.min(c.w, c.h) / 8)} reset={0} onChange={(v) => editSel((x) => (v ? void (x.border = { color: x.border?.color ?? "#ffffff", width: v }) : void delete x.border), "border")} onDone={settle} />
        {c.border && <Row label="Border colour"><ColorInput label="Border colour" value={c.border.color} onChange={(v) => editSel((x) => x.border && void (x.border.color = v), "bcolor")} onDone={settle} /></Row>}</>}
      <Toggle label="Shadow" checked={!!c.shadow} onChange={(on) => editSel((x, d) => { const m = Math.min(d.width, d.height); if (on) x.shadow = { x: 0, y: m * 0.012, blur: m * 0.03, color: "#000000aa" }; else delete x.shadow; })} />
      {c.shadow && <>
        {([["x", "Sideways", -150], ["y", "Down", -150], ["blur", "Softness", 0]] as const).map(([k, l, min]) => <Slider key={k} label={l} value={c.shadow![k]} min={min} max={150} onChange={(v) => editSel((x) => x.shadow && void (x.shadow[k] = v), "sh" + k)} onDone={settle} />)}
        <Row label="Shadow colour"><ColorInput label="Shadow colour" value={c.shadow.color} onChange={(v) => editSel((x) => x.shadow && void (x.shadow.color = v + x.shadow.color.slice(7)), "shc")} onDone={settle} /></Row>
        <Slider label="Shadow strength" value={Math.round((parseInt(c.shadow.color.slice(7) || "ff", 16) / 255) * 100)} min={0} max={100} unit="%" onChange={(v) => editSel((x) => x.shadow && void (x.shadow.color = x.shadow.color.slice(0, 7) + Math.round(v * 2.55).toString(16).padStart(2, "0")), "sha")} onDone={settle} />
      </>}
    </Section>
    {photo && <Section title="Whole canvas" open={false}><Button size="sm" onClick={() => edit(rotateCanvas)}><RotateCw className="size-4" />Rotate canvas 90°</Button></Section>}
  </>;
}

function ShapePanel({ c }: { c: Clip }) {
  const s = c.shape!;
  return (
    <Section title="Shape">
      <Row label="Kind"><Select aria-label="Shape" value={s.kind} onChange={(e) => editSel((x) => x.shape && void (x.shape.kind = e.target.value as typeof s.kind))}>{SHAPES.map((k) => <option key={k} value={k}>{cap(k)}</option>)}</Select></Row>
      <FillEditor value={s.fill} allowNone="No fill" onChange={(f) => editSel((x) => x.shape && void (x.shape.fill = f), "fill")} />
      <Slider label="Outline" value={s.strokeWidth ?? 0} min={0} max={Math.round(Math.min(c.w, c.h) / 4)} reset={0} onChange={(v) => editSel((x) => { if (x.shape) (x.shape.strokeWidth = v), (x.shape.stroke ??= "#ffffff"); }, "sw")} onDone={settle} />
      {!!s.strokeWidth && <Row label="Outline colour"><ColorInput label="Outline colour" value={s.stroke ?? "#ffffff"} onChange={(v) => editSel((x) => x.shape && void (x.shape.stroke = v), "sc")} onDone={settle} /></Row>}
      {s.kind === "rect" && <Slider label="Corner radius" value={s.radius ?? 0} min={0} max={Math.round(Math.min(c.w, c.h) / 2)} reset={0} onChange={(v) => editSel((x) => x.shape && void (x.shape.radius = v), "sr")} onDone={settle} />}
    </Section>
  );
}

function TextPanel({ c }: { c: Clip }) {
  const s = c.text!, m = useEditor((x) => Math.min(x.doc.width, x.doc.height));
  /** Captions share one look, so a style change goes to the whole caption track. */
  const [all, setAll] = useState(!!c.caption);
  const set = (fn: (t: NonNullable<Clip["text"]>) => void, key = "") => {
    if (!all) return editSel((x) => { if (x.text) fn(x.text), fitText(x); }, key);
    edit((d) => { for (const t of d.tracks) if (t.clips.some((x) => x.id === c.id)) for (const x of t.clips) if (x.text) fn(x.text), fitText(x); }, key);
  };
  const font = FONTS.find((f) => f.name === s.font);
  return <>
    <Section title="Text">
      <textarea aria-label="Text content" rows={3} value={s.text} className="w-full resize-y rounded-lg border border-line bg-bg p-2.5 focus:border-accent focus:outline-none" onBlur={settle}
        onChange={(e) => editClip(c.id, (x) => { x.text!.text = e.target.value; x.name = e.target.value.trim().slice(0, 60) || "Text"; fitText(x); }, "text")} />
      {c.caption && <Toggle label="Style all captions together" checked={all} onChange={setAll} />}
      <Row label="Font"><Select aria-label="Font" className="w-44" style={{ fontFamily: `"${s.font}"` }} value={s.font} onChange={(e) => { const f = FONTS.find((x) => x.name === e.target.value)!; set((t) => { t.font = f.name; if (!f.weights.includes(t.weight)) t.weight = f.weights.reduce((a, b) => (Math.abs(b - t.weight) < Math.abs(a - t.weight) ? b : a)); }); }}>
        {FONTS.map((f) => <option key={f.name} value={f.name}>{f.name}{f.hindi ? " (देवनागरी)" : ""}</option>)}
      </Select></Row>
      <Row label="Weight"><Select aria-label="Weight" value={s.weight} onChange={(e) => set((t) => void (t.weight = +e.target.value))}>{(font?.weights ?? [s.weight]).map((w) => <option key={w} value={w}>{w <= 400 ? "Regular" : w <= 500 ? "Medium" : w <= 600 ? "Semibold" : w <= 700 ? "Bold" : "Heavy"}</option>)}</Select>
        <IconButton label="Italic" active={!!s.italic} onClick={() => set((t) => void (t.italic = !t.italic))}><Italic /></IconButton>
        <IconButton label="All capitals" active={!!s.upper} onClick={() => set((t) => void (t.upper = !t.upper))}><span className="text-[12px] font-bold">AA</span></IconButton></Row>
      <Slider label="Size" value={s.size} min={8} max={Math.round(m * 0.5)} onChange={(v) => set((t) => void (t.size = v), "size")} onDone={settle} />
      <Segmented label="Alignment" value={s.align} onChange={(v) => set((t) => void (t.align = v))} options={[{ value: "left", label: <AlignLeft />, title: "Left" }, { value: "center", label: <AlignCenter />, title: "Centre" }, { value: "right", label: <AlignRight />, title: "Right" }]} />
      <Slider label="Line height" value={s.lineHeight} min={0.7} max={2.5} step={0.05} reset={1.15} onChange={(v) => set((t) => void (t.lineHeight = v), "lh")} onDone={settle} />
      <Slider label="Letter spacing" value={s.spacing} min={-80} max={300} reset={0} onChange={(v) => set((t) => void (t.spacing = v), "ls")} onDone={settle} />
    </Section>
    <Section title="Colour">
      <Row label="Text"><ColorInput label="Text colour" value={s.color} onChange={(v) => set((t) => void (t.color = v), "tc")} onDone={settle} /></Row>
      <Swatches onPick={(v) => set((t) => void (t.color = v))} />
      <Toggle label="Gradient" checked={!!s.gradient} onChange={(on) => set((t) => { if (on) t.gradient = "#ff7a18"; else delete t.gradient; })} />
      {s.gradient && <Row label="Second colour"><ColorInput label="Gradient colour" value={s.gradient} onChange={(v) => set((t) => void (t.gradient = v), "tg")} onDone={settle} /></Row>}
      {(c.caption || c.anim?.in === "karaoke") && <Row label="Spoken word"><ColorInput label="Spoken word colour" value={s.accent ?? "#ffd23f"} onChange={(v) => set((t) => void (t.accent = v), "ta")} onDone={settle} /></Row>}
    </Section>
    <Section title="Outline and background">
      <Slider label="Outline" value={s.stroke ?? 0} min={0} max={Math.max(4, Math.round(s.size * 0.25))} step={0.5} reset={0} onChange={(v) => set((t) => void (t.stroke = v), "st")} onDone={settle} />
      {!!s.stroke && <Row label="Outline colour"><ColorInput label="Outline colour" value={s.strokeColor ?? "#000000"} onChange={(v) => set((t) => void (t.strokeColor = v), "stc")} onDone={settle} /></Row>}
      <Toggle label="Background" checked={!!s.bg} onChange={(on) => set((t) => { if (on) (t.bg = "#000000"), (t.bgPad = Math.round(t.size * 0.3)), (t.bgRadius = Math.round(t.size * 0.2)); else delete t.bg; })} />
      {s.bg && <>
        <Row label="Background colour"><ColorInput label="Background colour" value={s.bg} onChange={(v) => set((t) => void (t.bg = v), "bg")} onDone={settle} /></Row>
        <Slider label="Padding" value={s.bgPad ?? 0} min={0} max={Math.round(s.size)} onChange={(v) => set((t) => void (t.bgPad = v), "bp")} onDone={settle} />
        <Slider label="Roundness" value={s.bgRadius ?? 0} min={0} max={Math.round(s.size)} onChange={(v) => set((t) => void (t.bgRadius = v), "br")} onDone={settle} />
      </>}
    </Section>
  </>;
}

const Group = ({ c, live, list }: { c: Clip; live: Clip; list: { key: string; label: string; min?: number }[] }) => <>{list.map((a) => <PropSlider key={a.key} c={c} live={live} prop={`adjust.${a.key}`} label={a.label} min={a.min ?? -100} max={100} reset={0} />)}</>;

function Color({ c }: { c: Clip }) {
  const live = useLive(c), [hue, setHue] = useState(0), [zone, setZone] = useState<"sh" | "mi" | "hi">("sh"), assets = useLibrary((s) => s.assets), luts = [...assets.values()].filter((a) => a.kind === "lut"), file = useRef<HTMLInputElement>(null);
  const clear = () => editSel((x) => { delete x.adjust; delete x.curves; delete x.filter; delete x.lut; });
  return <>
    {c.filter && <Section title="Filter"><Slider label={FILTERS.find((f) => f.id === c.filter!.id)?.name ?? "Custom"} value={c.filter.amount * 100} min={0} max={100} unit="%" onChange={(v) => editSel((x) => x.filter && void (x.filter.amount = v / 100), "famt")} onDone={settle} /></Section>}
    <Section title="Light"><Group c={c} live={live} list={LIGHT} /></Section>
    <Section title="Colour"><Group c={c} live={live} list={COLOR} /></Section>
    <Section title="Detail" open={false}><Group c={c} live={live} list={DETAIL} /></Section>
    <Section title="Curves" open={false}><Curves c={c} /></Section>
    <Section title="Selective colour" open={false}>
      <div className="flex justify-between">{HUES.map((h, i) => <button key={h} type="button" aria-label={`Colour range ${i + 1}`} aria-pressed={hue === i} onClick={() => setHue(i)} className={cx("size-6 rounded-full border-2", hue === i ? "border-ink" : "border-transparent")} style={{ background: h }} />)}</div>
      <Group c={c} live={live} list={[{ key: `h${hue}`, label: "Hue" }, { key: `s${hue}`, label: "Saturation" }, { key: `l${hue}`, label: "Lightness" }]} />
    </Section>
    <Section title="Colour balance" open={false}>
      <Segmented label="Tones" value={zone} onChange={setZone} options={[{ value: "sh", label: "Shadows" }, { value: "mi", label: "Midtones" }, { value: "hi", label: "Highlights" }]} />
      <Group c={c} live={live} list={[{ key: `${zone}R`, label: "Cyan to red" }, { key: `${zone}G`, label: "Magenta to green" }, { key: `${zone}B`, label: "Yellow to blue" }]} />
    </Section>
    <Section title="LUT" open={false}>
      <Row label="Look"><Select aria-label="LUT" className="w-40" value={c.lut?.assetId ?? ""} onChange={(e) => editSel((x) => { if (e.target.value) x.lut = { assetId: e.target.value, amount: x.lut?.amount ?? 1 }; else delete x.lut; })}><option value="">None</option>{luts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Row>
      {c.lut && <Slider label="Strength" value={c.lut.amount * 100} min={0} max={100} unit="%" onChange={(v) => editSel((x) => x.lut && void (x.lut.amount = v / 100), "lut")} onDone={settle} />}
      <Button size="sm" onClick={() => file.current!.click()}>Upload .cube file</Button>
      <input ref={file} type="file" accept=".cube" hidden onChange={async (e) => { const [a] = await useLibrary.getState().add(e.target.files!); if (a) editClip(c.id, (x) => void (x.lut = { assetId: a.id, amount: 1 })); }} />
    </Section>
    <div className="px-4 pt-4"><Button size="sm" look="ghost" className="w-full" onClick={clear}>Reset all colour changes</Button></div>
  </>;
}

const CH = [["rgb", "All", "#ededf0"], ["r", "Red", "#ff6b61"], ["g", "Green", "#5ccf8b"], ["b", "Blue", "#6ea0ff"]] as const;
const flat = () => ({ rgb: [0, 0, 1, 1], r: [0, 0, 1, 1], g: [0, 0, 1, 1], b: [0, 0, 1, 1] });
function Curves({ c }: { c: Clip }) {
  const [ch, setCh] = useState<(typeof CH)[number][0]>("rgb"), svg = useRef<SVGSVGElement>(null), held = useRef(-1), S = 240;
  const cv = c.curves ?? flat(), pts = cv[ch], color = CH.find((x) => x[0] === ch)![2];
  const set = (p: number[], key: string) => editSel((x) => { x.curves = { ...(x.curves ?? flat()), [ch]: p }; if (CH.every(([k]) => identityCurve(x.curves![k]))) delete x.curves; }, key);
  const at = (e: React.PointerEvent) => { const r = svg.current!.getBoundingClientRect(), cl = (v: number) => Math.min(1, Math.max(0, v)); return [cl((e.clientX - r.left) / r.width), cl(1 - (e.clientY - r.top) / r.height)]; };
  const line = Array.from(curveTable(pts, 61), (y, i) => `${i ? "L" : "M"}${(i / 60) * S},${(1 - y) * S}`).join("");
  return <>
    <Segmented label="Channel" value={ch} onChange={setCh} options={CH.map(([value, label]) => ({ value, label }))} />
    <svg ref={svg} viewBox={`0 0 ${S} ${S}`} className="w-full touch-none rounded-lg bg-bg" role="application" aria-label="Curve. Click to add a point, double-click a point to remove it"
      onPointerDown={(e) => {
        const [x, y] = at(e);
        svg.current!.setPointerCapture(e.pointerId);
        let i = -1;
        for (let k = 0; k < pts.length; k += 2) if (Math.hypot(pts[k] - x, pts[k + 1] - y) < 0.07) i = k;
        if (i < 0) {
          if (pts.length >= 24) return;
          i = pts.findIndex((v, k) => k % 2 === 0 && v > x);
          if (i < 0) i = pts.length;
          set([...pts.slice(0, i), x, y, ...pts.slice(i)], "!curve");
        }
        held.current = i;
      }}
      onPointerMove={(e) => {
        const i = held.current;
        if (i < 0) return;
        const [x, y] = at(e), p = [...pts];
        p[i] = Math.min((p[i + 2] ?? 1.01) - 0.01, Math.max((p[i - 2] ?? -0.01) + 0.01, x));
        p[i + 1] = y;
        set(p, "!curve");
      }}
      onPointerUp={() => ((held.current = -1), settle())}
      onDoubleClick={(e) => { const [x, y] = at(e as any); for (let k = 2; k < pts.length - 2; k += 2) if (Math.hypot(pts[k] - x, pts[k + 1] - y) < 0.09) return set([...pts.slice(0, k), ...pts.slice(k + 2)], ""); }}>
      {[1, 2, 3].map((i) => <path key={i} d={`M${(i * S) / 4},0V${S}M0,${(i * S) / 4}H${S}`} stroke="#2c2c31" fill="none" />)}
      <path d={line} fill="none" stroke={color} strokeWidth={2} />
      {pts.map((x, i) => (i % 2 ? null : <circle key={i} cx={x * S} cy={(1 - pts[i + 1]) * S} r={5} fill="#111113" stroke={color} strokeWidth={2} />))}
    </svg>
    <div className="flex justify-between"><span className="text-[12px] text-muted">Double-click a point to remove it</span><button type="button" className="text-[12px] text-accent-text" onClick={() => set([0, 0, 1, 1], "")}>Reset</button></div>
  </>;
}

function Effects({ c }: { c: Clip }) {
  const live = useLive(c), pic = c.type === "video" || c.type === "image", key = c.chroma;
  return <>
    <Section title="Stylize"><Group c={c} live={live} list={STYLIZE.filter((s) => pic || !["mono", "sepia"].includes(s.key))} />{!pic && <Group c={c} live={live} list={[{ key: "blur", label: "Blur", min: 0 }, { key: "glow", label: "Glow", min: 0 }]} />}</Section>
    {pic && <Section title="Green screen">
      <Toggle label="Remove a background colour" checked={!!key} onChange={(on) => editSel((x) => { if (on) x.chroma = { color: "#00d030", tolerance: 0.35, soft: 0.3 }; else delete x.chroma; })} />
      {key && <>
        <Row label="Colour"><ColorInput label="Key colour" value={key.color} onChange={(v) => editSel((x) => x.chroma && void (x.chroma.color = v), "kc")} onDone={settle} />
          <IconButton label="Pick the colour from the preview" onClick={() => { const old = c.chroma; editClip(c.id, (x) => void delete x.chroma, "!pick"); useEditor.setState({ onPick: (color) => (editClip(c.id, (x) => void (x.chroma = { ...old!, color }), "!pick"), settle()) }); toast("Click the background colour in the preview"); }}><Pipette /></IconButton></Row>
        <Slider label="Range" value={key.tolerance * 100} min={0} max={100} onChange={(v) => editSel((x) => x.chroma && void (x.chroma.tolerance = v / 100), "kt")} onDone={settle} />
        <Slider label="Edge softness" value={key.soft * 100} min={0} max={100} onChange={(v) => editSel((x) => x.chroma && void (x.chroma.soft = v / 100), "ks")} onDone={settle} />
      </>}
    </Section>}
    {pic && <Section title="Perspective" open={false}><Group c={c} live={live} list={PERSPECTIVE} /></Section>}
    {(c.eraser?.length || c.spots?.length) ? <Section title="Touch-ups">
      {!!c.eraser?.length && <Button size="sm" onClick={() => editClip(c.id, (x) => void delete x.eraser)}>Bring back erased areas</Button>}
      {!!c.spots?.length && <Button size="sm" onClick={() => editClip(c.id, (x) => void delete x.spots)}>Remove retouching ({c.spots.length})</Button>}
    </Section> : null}
  </>;
}

/** Runs a server job on the clip's file and swaps the result in. */
function useDerive(c: Clip) {
  const [busy, setBusy] = useState<string | null>(null);
  return { busy, run: async (op: string, done?: (x: Clip, d: Doc, duration: number) => void) => {
    setBusy(op);
    try {
      const lib = useLibrary.getState(), a = await api(`assets/${c.assetId}/derive`, { body: { op } });
      lib.put(a);
      const r = await lib.whenReady(a.id);
      if (r.status === "ready") editClip(c.id, (x, d) => { x.assetId = r.id; done?.(x, d, r.duration ?? 0); }), toast("Done. The original file is still in your uploads", "ok");
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(null); }
  } };
}

function Audio({ c }: { c: Clip }) {
  const live = useLive(c), { busy, run } = useDerive(c), a = useLibrary((s) => s.assets.get(c.assetId ?? "")), eq = c.eq ?? [0, 0, 0];
  if (a && !a.hasAudio) return <p className="p-4 text-muted">This clip has no sound.</p>;
  return <>
    <Section title="Volume">
      <PropSlider c={c} live={live} prop="volume" label="Volume" min={0} max={200} unit="%" reset={1} k={100} />
      <Toggle label="Mute" checked={!!c.muted} onChange={(v) => editSel((x) => void (x.muted = v))} />
      {(["fadeIn", "fadeOut"] as const).map((k) => <Slider key={k} label={k === "fadeIn" ? "Fade in" : "Fade out"} value={c[k] ?? 0} min={0} max={Math.min(10, c.duration)} step={0.1} unit="s" reset={0} onChange={(v) => editSel((x) => void (x[k] = v), k)} onDone={settle} />)}
      <Toggle label="Lower under other sound" checked={!!c.duck} onChange={(v) => editSel((x) => void (x.duck = v))} />
      <p className="text-[12.5px] text-muted">Turn this on for music, so it gets quieter while a voice or video plays.</p>
    </Section>
    <Section title="Equalizer">{["Low", "Mid", "High"].map((l, i) => <Slider key={l} label={l} value={eq[i]} min={-18} max={18} step={0.5} unit=" dB" reset={0} onChange={(v) => editSel((x) => { const e = [...(x.eq ?? [0, 0, 0])] as [number, number, number]; e[i] = v; x.eq = e; }, "eq" + i)} onDone={settle} />)}</Section>
    <Section title="Clean up">
      <div className="flex flex-wrap gap-2"><Button size="sm" busy={busy === "denoise"} disabled={!!busy} onClick={() => run("denoise")}>Reduce noise</Button><Button size="sm" busy={busy === "enhance"} disabled={!!busy} onClick={() => run("enhance")}>Enhance voice</Button>
        {c.type === "video" && !c.muted && !c.freeze && <Button size="sm" onClick={() => { let id: string | null = null; edit((d) => void (id = detachAudio(d, c.id))); if (id) select(id); }}><Link2Off className="size-4" />Separate audio</Button>}</div>
    </Section>
  </>;
}

function Speed({ c }: { c: Clip }) {
  const { busy, run } = useDerive(c), sp = c.speed ?? 1;
  if (c.freeze) return <p className="p-4 text-muted">This is a still frame. Drag its edges on the timeline to change how long it shows.</p>;
  const set = (v: number) => edit((d) => useEditor.getState().sel.forEach((id) => setSpeed(d, id, v)), "speed");
  return <>
    <Section title="Speed">
      <Slider label="Speed" value={sp} min={0.1} max={8} step={0.05} unit="×" reset={1} onChange={(v) => set(Math.max(0.1, v))} onDone={settle} />
      <div className="grid grid-cols-6 gap-1">{[0.25, 0.5, 1, 1.5, 2, 4].map((v) => <button key={v} type="button" aria-pressed={sp === v} onClick={() => (set(v), settle())} className={cx("rounded-md py-1.5 font-mono text-[11.5px]", sp === v ? "bg-accent text-accent-ink" : "bg-raised hover:bg-hover")}>{v}×</button>)}</div>
      <p className="text-[12.5px] text-muted">Voices keep their pitch at any speed.</p>
    </Section>
    <Section title="Whole clip">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={busy === "reverse"} disabled={!!busy} onClick={() => run("reverse", (x, _d, dur) => { x.in = Math.max(0, dur - (x.in ?? 0) - x.duration * speedOf(x)); })}>Reverse</Button>
        {c.type === "video" && <Button size="sm" busy={busy === "stabilize"} disabled={!!busy} onClick={() => run("stabilize")}>Stabilize</Button>}
      </div>
      <p className="text-[12.5px] text-muted">These make a new file in the background. You can keep editing.</p>
    </Section>
  </>;
}

const ANIM_LABEL: Record<string, string> = { none: "None", fade: "Fade", rise: "Rise", drop: "Drop", pop: "Pop", blur: "Blur", typewriter: "Typewriter", words: "Word by word", karaoke: "Highlight spoken word" };
function Animate({ c }: { c: Clip }) {
  const a = c.anim ?? { in: "none" as const, out: "none" as const, duration: 0.5 }, isText = c.type === "text";
  const set = (p: Partial<typeof a>, key = "") => editSel((x) => { x.anim = { ...a, ...x.anim, ...p }; if (x.anim.in === "none" && x.anim.out === "none") delete x.anim; }, key);
  const kinds = TEXT_ANIMS.filter((k) => isText || !["typewriter", "words", "karaoke"].includes(k)), time = useEditor((s) => s.time), props = Object.entries(c.keys ?? {});
  return <>
    <Section title="Entrance and exit">
      <Row label="In"><Select aria-label="Entrance" value={a.in} onChange={(e) => set({ in: e.target.value as typeof a.in })}>{kinds.map((k) => <option key={k} value={k}>{ANIM_LABEL[k]}</option>)}</Select></Row>
      <Row label="Out"><Select aria-label="Exit" value={a.out} onChange={(e) => set({ out: e.target.value as typeof a.out })}>{kinds.filter((k) => !["typewriter", "words", "karaoke"].includes(k)).map((k) => <option key={k} value={k}>{ANIM_LABEL[k]}</option>)}</Select></Row>
      {c.anim && <Slider label="Length" value={a.duration} min={0.1} max={Math.max(0.2, Math.min(5, c.duration))} step={0.05} unit="s" onChange={(v) => set({ duration: v }, "ad")} onDone={settle} />}
    </Section>
    <Section title="Keyframes">
      {!props.length && <p className="text-[13px] text-muted">Move the playhead, then press the diamond beside any slider. Change the value at another time to animate between them.</p>}
      {props.map(([p, ks]) => (
        <div key={p} className="space-y-1"><div className="text-[13px] text-muted">{cap(p.replace("adjust.", ""))}</div>
          {ks.map((k) => (
            <div key={k.t} className={cx("flex items-center gap-2 rounded-md px-2 py-0.5", Math.abs(time - c.start - k.t) < 0.02 ? "bg-hover" : "bg-raised")}>
              <button type="button" className="flex-1 text-left font-mono text-[12px]" onClick={() => seek(Math.min(clipEnd(c), c.start + k.t))}>{k.t.toFixed(2)}s = {Math.round(k.v * 100) / 100}</button>
              <Select aria-label="Easing" className="!h-6 border-0 text-[12px]" value={k.ease} onChange={(e) => editClip(c.id, (x) => { const h = x.keys![p].find((q) => q.t === k.t); if (h) h.ease = e.target.value as typeof k.ease; })}><option value="linear">Linear</option><option value="in">Ease in</option><option value="out">Ease out</option><option value="in-out">Smooth</option><option value="hold">Hold</option></Select>
              <button type="button" aria-label="Remove keyframe" className="text-muted hover:text-ink" onClick={() => editClip(c.id, (x) => { x.keys![p] = x.keys![p].filter((q) => q.t !== k.t); if (!x.keys![p].length) delete x.keys![p]; if (!Object.keys(x.keys!).length) delete x.keys; })}><X className="size-3.5" /></button>
            </div>
          ))}
        </div>
      ))}
    </Section>
  </>;
}
