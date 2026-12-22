"use client";
import { ChevronDown, Diamond } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cx, Slider, ColorInput } from "@/components/ui";
import { isPhoto } from "@/engine/ops";
import type { Clip, Fill } from "@/engine/schema";
import { useBrand } from "@/lib/brand-kit";
import { editClip, editSel, keyState, setProp, settle, toggleKey, useEditor } from "./store";

export function Section({ title, children, open = true, extra }: { title: string; children: ReactNode; open?: boolean; extra?: ReactNode }) {
  const [on, setOn] = useState(open);
  return (
    <section className="border-b border-line px-4 py-3">
      <div className="flex items-center">
        <button type="button" aria-expanded={on} onClick={() => setOn(!on)} className="flex flex-1 items-center gap-1.5 text-left text-[13px] font-semibold">
          <ChevronDown className={cx("size-3.5 text-muted transition-transform", !on && "-rotate-90")} />{title}
        </button>
        {extra}
      </div>
      {on && <div className="mt-3 space-y-2.5">{children}</div>}
    </section>
  );
}

export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex min-h-8 items-center justify-between gap-3"><span className="text-[13px] text-muted">{label}</span><div className="flex items-center gap-1.5">{children}</div></div>;

/** Diamond that adds or removes a keyframe at the playhead. */
export function KeyButton({ c, prop, label }: { c: Clip; prop: string; label: string }) {
  const video = useEditor((s) => !isPhoto(s.doc)), st = useEditor((s) => keyState(c, prop, s.time));
  if (!video) return null;
  const text = st === "here" ? `Remove ${label.toLowerCase()} keyframe` : `Add ${label.toLowerCase()} keyframe`;
  return <button type="button" aria-label={text} title={text} onClick={() => toggleKey(c.id, prop)} className="grid size-5 place-items-center rounded hover:bg-raised"><Diamond className={cx("size-3", st === "here" ? "fill-accent text-accent" : st === "some" ? "text-accent" : "text-muted")} /></button>;
}

/** Slider bound to a clip property, with a keyframe button. */
export function PropSlider({ c, live, prop, label, min, max, step, reset, unit, k = 1 }: { c: Clip; live: Clip; prop: string; label: string; min: number; max: number; step?: number; reset?: number; unit?: string; k?: number }) {
  const v = prop.startsWith("adjust.") ? ((live.adjust as any)?.[prop.slice(7)] ?? 0) : ((live as any)[prop] ?? reset ?? 0);
  return <Slider label={label} value={v * k} min={min} max={max} step={step} unit={unit} reset={reset === undefined ? undefined : reset * k} onChange={(n) => editSel((x) => setProp(x, prop, n / k), prop)} onDone={settle} extra={<KeyButton c={c} prop={prop} label={label} />} />;
}

export function Swatches({ onPick }: { onPick: (c: string) => void }) {
  const brand = useBrand((s) => s.kit?.colors) ?? [];
  const list = [...brand, "#ffffff", "#000000", "#ff4b3e", "#ffb224", "#ffe14a", "#2fbf71", "#1fa3b5", "#3b6cff", "#8b5cf6", "#ff5fa2"].slice(0, 20);
  return <div className="flex flex-wrap gap-1.5">{list.map((c, i) => <button key={c + i} type="button" aria-label={`Use ${c}`} title={i < brand.length ? `Brand colour ${c}` : c} onClick={() => (onPick(c), settle())} className="size-5 rounded-full border border-white/25" style={{ background: c }} />)}</div>;
}

export function FillEditor({ value, onChange, allowNone }: { value: Fill; onChange: (f: Fill) => void; allowNone?: string }) {
  const first = value.type === "solid" ? value.color : value.type === "none" ? "#ffffff" : value.from;
  const grad = value.type === "linear" || value.type === "radial";
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1">
        {([["solid", "Colour"], ["linear", "Gradient"], ["radial", "Radial"], ...(allowNone ? [["none", allowNone]] : [])] as const).map(([t, l]) => (
          <button key={t} type="button" aria-pressed={value.type === t} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", value.type === t ? "bg-hover text-ink" : "bg-raised text-muted hover:text-ink")}
            onClick={() => (onChange(t === "solid" ? { type: "solid", color: first } : t === "none" ? { type: "none" } : { type: t as "linear", angle: grad ? value.angle : 160, from: first, to: grad ? value.to : "#1b1b3a" }), settle())}>{l}</button>
        ))}
      </div>
      {value.type === "solid" && <><ColorInput label="Colour" value={value.color} onChange={(color) => onChange({ type: "solid", color })} onDone={settle} /><Swatches onPick={(color) => onChange({ type: "solid", color })} /></>}
      {grad && <>
        <div className="flex gap-2"><ColorInput label="First colour" value={value.from} onChange={(from) => onChange({ ...value, from })} onDone={settle} /><ColorInput label="Second colour" value={value.to} onChange={(to) => onChange({ ...value, to })} onDone={settle} /></div>
        {value.type === "linear" && <Slider label="Angle" value={value.angle} min={0} max={360} unit="°" onChange={(angle) => onChange({ ...value, angle })} onDone={settle} />}
      </>}
    </div>
  );
}
export { editClip };
