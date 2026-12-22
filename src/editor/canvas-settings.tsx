"use client";
import { useState } from "react";
import { Button, Input, Select, cx } from "@/components/ui";
import { isPhoto, resizeDoc } from "@/engine/ops";
import { SIZES } from "@/lib/presets";
import { FillEditor, Row, Section } from "./controls";
import { edit, useEditor } from "./store";

export function CanvasSettings() {
  const doc = useEditor((s) => s.doc), photo = isPhoto(doc), [w, setW] = useState(String(doc.width)), [h, setH] = useState(String(doc.height));
  const apply = (W: number, H: number) => { edit((d) => resizeDoc(d, W, H)); setW(String(W)); setH(String(H)); };
  const ok = [w, h].every((v) => Number.isInteger(+v) && +v >= 16 && +v <= 8192);
  return <>
    <Section title="Size">
      <div className="grid grid-cols-2 gap-1.5">
        {SIZES.filter((s) => s.kind === "both" || s.kind === (photo ? "photo" : "video")).map((s) => (
          <button key={s.id} type="button" onClick={() => apply(s.w, s.h)} className={cx("rounded-lg border px-2.5 py-2 text-left", doc.width === s.w && doc.height === s.h ? "border-accent" : "border-line hover:bg-raised")}>
            <span className="block truncate text-[12.5px] font-medium">{s.name}</span><span className="font-mono text-[11px] text-muted">{s.w} × {s.h}</span>
          </button>
        ))}
      </div>
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) apply(+w, +h); }}>
        <Input aria-label="Width" inputMode="numeric" className="!h-8 font-mono text-[13px]" value={w} onChange={(e) => setW(e.target.value)} />×<Input aria-label="Height" inputMode="numeric" className="!h-8 font-mono text-[13px]" value={h} onChange={(e) => setH(e.target.value)} />
        <Button type="submit" size="sm" disabled={!ok}>Resize</Button>
      </form>
    </Section>
    <Section title="Background"><FillEditor value={doc.background} allowNone={photo ? "Transparent" : undefined} onChange={(f) => edit((d) => void (d.background = f), "bg")} /></Section>
    {!photo && <Section title="Timeline"><Row label="Frame rate"><Select aria-label="Frame rate" value={doc.fps} onChange={(e) => edit((d) => void (d.fps = +e.target.value))}>{[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}</Select></Row></Section>}
  </>;
}
