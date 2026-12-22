"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { create } from "zustand";
import { addClip, assetClip, emptyDoc } from "@/engine/ops";
import type { Doc } from "@/engine/schema";
import { loadFonts } from "@/engine/text";
import { api } from "@/lib/api";
import { useLibrary } from "@/lib/library";
import { SIZES } from "@/lib/presets";
import type { Template } from "@/lib/templates";
import { toast } from "@/lib/toast";
import type { AssetInfo } from "@/lib/types";
import { Button, Dialog, Input, Segmented } from "./ui";

export const useNewProject = create<{ shown: boolean; kind: "video" | "photo"; open: (k?: "video" | "photo") => void; close: () => void }>((set) => ({ shown: false, kind: "video", open: (kind = "video") => set({ shown: true, kind }), close: () => set({ shown: false }) }));

export function useCreate() {
  const router = useRouter(), [busy, setBusy] = useState("");
  const make = async (key: string, name: string, doc: Doc) => {
    setBusy(key);
    try { const { id } = await api("projects", { body: { name, doc } }); useNewProject.getState().close(); router.push(`/edit/${id}`); } catch (e: any) { toast(e.message, "error"); setBusy(""); }
  };
  return {
    busy, make,
    fromTemplate: async (t: Template) => { setBusy(t.id); await loadFonts(t.build().tracks.flatMap((x) => x.clips)); await make(t.id, t.name, t.build()); },
    /** A photo project takes the size of its picture. A video project takes its shape and frame rate. */
    fromAsset: (a: AssetInfo) => {
      const photo = a.kind === "image", w = a.width || 1920, h = a.height || 1080, k = photo ? Math.min(1, 6000 / Math.max(w, h)) : 1080 / Math.min(w, h), even = (n: number) => Math.max(16, Math.round((n * k) / 2) * 2);
      const audio = a.kind === "audio", d = emptyDoc(photo ? "photo" : "video", audio ? 1920 : even(w), audio ? 1080 : even(h), [24, 25, 30, 50, 60].reduce((b, f) => (Math.abs(f - (a.fps ?? 30)) < Math.abs(b - (a.fps ?? 30)) ? f : b), 30));
      if (photo) d.background = { type: "none" };
      const c = assetClip(d, a, 0);
      if (!audio) (c.w = d.width), (c.h = d.height);
      addClip(d, c);
      return make(a.id, a.name.replace(/\.\w+$/, "").slice(0, 120) || "Untitled", d);
    },
  };
}

export function NewProject() {
  const { shown, kind, open, close } = useNewProject(), { busy, make, fromAsset } = useCreate(), [w, setW] = useState("1080"), [h, setH] = useState("1080"), [waiting, setWaiting] = useState(false);
  if (!shown) return null;
  const ok = [w, h].every((v) => Number.isInteger(+v) && +v >= 16 && +v <= 8192);
  return (
    <Dialog title="New project" onClose={close} wide>
      <Segmented label="Kind of project" value={kind} onChange={open} options={[{ value: "video", label: "Video" }, { value: "photo", label: "Photo or design" }]} />
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {SIZES.filter((s) => s.kind === kind || s.kind === "both").map((s) => (
          <button key={s.id} type="button" disabled={!!busy} onClick={() => make(s.id, s.name, emptyDoc(kind, s.w, s.h))} className="flex flex-col items-center gap-3 rounded-xl border border-line px-2 pb-3 pt-5 hover:border-accent disabled:opacity-60">
            <span className="grid h-16 place-items-center"><span className="block rounded-[3px] border-2 border-muted" style={{ width: (s.w / Math.max(s.w, s.h)) * 60, height: (s.h / Math.max(s.w, s.h)) * 60 }} /></span>
            <span className="text-center"><span className="block text-[13.5px] font-medium">{s.name}</span><span className="font-mono text-[11.5px] text-muted">{s.w} × {s.h}</span></span>
          </button>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-4 border-t border-line pt-5">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) void make("custom", "Untitled", emptyDoc(kind, +w, +h)); }}>
          <label className="text-[13px] font-medium">Width<Input inputMode="numeric" className="mt-1 !w-24 font-mono" value={w} onChange={(e) => setW(e.target.value)} /></label>
          <label className="text-[13px] font-medium">Height<Input inputMode="numeric" className="mt-1 !w-24 font-mono" value={h} onChange={(e) => setH(e.target.value)} /></label>
          <Button type="submit" size="lg" className="!h-10" disabled={!ok} busy={busy === "custom"}>Custom size</Button>
        </form>
        <label className="ml-auto">
          <span className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink">{waiting ? "Preparing your file…" : kind === "photo" ? "Open a picture" : "Start from a file"}</span>
          <input type="file" className="sr-only" disabled={waiting} accept={kind === "photo" ? "image/*" : "video/*,image/*,audio/*,.mkv,.mov"} onChange={async (e) => { if (!e.target.files?.length) return; setWaiting(true); const [a] = await useLibrary.getState().add([...e.target.files].slice(0, 1)); setWaiting(false); if (a?.status === "ready") void fromAsset(a); else if (!a) toast(useLibrary.getState().uploads.find((u) => u.error)?.error ?? "The upload did not finish", "error"); }} />
        </label>
      </div>
    </Dialog>
  );
}
