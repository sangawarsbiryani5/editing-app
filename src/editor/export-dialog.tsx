"use client";
import { Check, Download, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { Button, cx, Dialog, Segmented, Select, Toggle } from "@/components/ui";
import { Cancelled, exportStill, exportTimeline, MIME, outputSize, videoBitrate, type ExportOptions } from "@/engine/export";
import { isPhoto } from "@/engine/ops";
import type { Doc } from "@/engine/schema";
import { docDuration } from "@/engine/timing";
import { api } from "@/lib/api";
import { useLibrary } from "@/lib/library";
import { toast } from "@/lib/toast";
import { bytes, save, uploadFile } from "@/lib/upload";
import { Row } from "./controls";
import { useEditor } from "./store";

type Job = { projectId: string; name: string; doc: Doc; o: ExportOptions; status: "running" | "done" | "failed" | "cancelled"; done: number; stage: string; eta: number | null; error?: string; blob?: Blob; abort: AbortController; kept?: "saving" | "yes" | "no" };
export const useExport = create<{ job: Job | null }>(() => ({ job: null }));
const patch = (job: Job, p: Partial<Job>) => useExport.setState((s) => (s.job?.abort === job.abort ? { job: { ...s.job, ...p } } : s));

const fileName = (j: Job) => `${j.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "export"}.${j.o.format}`;
export const download = (j: Job) => { const u = URL.createObjectURL(j.blob!); save(u, fileName(j)); setTimeout(() => URL.revokeObjectURL(u), 60_000); };

/** Renders in this tab. Editing can go on meanwhile, because the document it renders never changes. */
export async function startExport(projectId: string, name: string, doc: Doc, o: ExportOptions) {
  const job: Job = { projectId, name, doc, o, status: "running", done: 0, stage: "Starting", eta: null, abort: new AbortController() };
  useExport.setState({ job });
  const still = ["png", "jpg", "webp"].includes(o.format), t0 = performance.now();
  // History is a convenience. Failing to record it never stops an export.
  const row = await api("exports", { body: { projectId, format: o.format, settings: { ...o } } }).catch(() => null);
  const finish = (body: object) => row && api(`exports/${row.id}`, { method: "PATCH", body }).catch(() => {});
  try {
    const assets = useLibrary.getState().assets;
    const blob = still ? await exportStill(doc, assets, o) : await exportTimeline(doc, assets, o, ({ done, stage }) => patch(job, { done, stage, eta: done > 0.03 ? ((performance.now() - t0) / 1000) * (1 / done - 1) : null }), job.abort.signal);
    patch(job, { status: "done", done: 1, blob, kept: "saving" });
    download({ ...job, blob });
    try {
      const a = await uploadFile(new File([blob], fileName(job), { type: MIME[o.format] }), { isExport: true });
      await finish({ status: "done", assetId: a.id, size: blob.size });
      patch(job, { kept: "yes" });
    } catch {
      await finish({ status: "done", size: blob.size });
      patch(job, { kept: "no" });
    }
  } catch (e: any) {
    const cancelled = e instanceof Cancelled;
    if (!cancelled) console.error(e);
    patch(job, { status: cancelled ? "cancelled" : "failed", error: cancelled ? undefined : e.message });
    if (!cancelled) toast(`Export failed: ${e.message}`, "error");
    finish({ status: cancelled ? "cancelled" : "failed", error: cancelled ? undefined : String(e.message).slice(0, 500) });
  }
}

const HEIGHTS: [number, string][] = [[480, "480p"], [720, "720p"], [1080, "1080p"], [1440, "2K"], [2160, "4K"]];
const time = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { doc, id, name } = useEditor(), photo = isPhoto(doc), job = useExport((s) => s.job), short = Math.min(doc.width, doc.height), dur = docDuration(doc);
  const formats = photo ? ["png", "jpg", "webp"] : ["mp4", "mov", "webm", "gif", "mp3", "wav", "png"];
  const [o, setO] = useState<ExportOptions>({ format: photo ? "png" : "mp4", height: photo ? short : Math.min(1080, short), fps: doc.fps, quality: "high" });
  const set = (p: Partial<ExportOptions>) => setO({ ...o, ...p }), video = ["mp4", "mov", "webm"].includes(o.format), gif = o.format === "gif", still = ["png", "jpg", "webp"].includes(o.format), sound = o.format === "mp3" || o.format === "wav";
  const size = outputSize(doc, gif ? Math.min(o.height!, 720) : o.height), sizes: [number, string][] = photo ? [0.5, 1, 2].map((k) => [Math.round(short * k), `${k}×`]) : HEIGHTS.filter(([h]) => !gif || h <= 720);
  const guess = video ? ((videoBitrate(size.width, size.height, o.fps!, o.quality!) + 192_000) / 8) * dur : null;

  if (job && job.projectId === id && job.status !== "cancelled") return (
    <Dialog title={job.status === "running" ? "Exporting" : job.status === "done" ? "Export ready" : "Export failed"} onClose={onClose}>
      {job.status === "running" && <div className="space-y-4">
        <div className="flex items-baseline justify-between"><span className="font-mono text-4xl font-medium">{Math.round(job.done * 100)}%</span><span className="text-muted">{job.stage}{job.eta && job.done < 1 ? `, about ${time(job.eta)} left` : ""}</span></div>
        <div role="progressbar" aria-valuenow={Math.round(job.done * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent transition-[width]" style={{ width: `${job.done * 100}%` }} /></div>
        <p className="text-[13px] text-muted">You can close this window and keep editing. Keep the browser tab open until it finishes.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => job.abort.abort()}><X className="size-4" />Cancel export</Button><Button look="primary" onClick={onClose}>Keep editing</Button></div>
      </div>}
      {job.status === "done" && <div className="space-y-4">
        <p className="flex items-center gap-2"><Check className="size-5 text-ok" />{fileName(job)}, {bytes(job.blob!.size)}. The download has started.</p>
        <p className="text-[13px] text-muted">{job.kept === "yes" ? "A copy is in your export history." : job.kept === "saving" ? "Saving a copy to your export history." : "It could not be copied to your export history. Check your storage space."}</p>
        <div className="flex justify-end gap-2"><Button onClick={() => useExport.setState({ job: null })}>Export again</Button><Button look="primary" onClick={() => download(job)}><Download className="size-4" />Download</Button></div>
      </div>}
      {job.status === "failed" && <div className="space-y-4">
        <p>{job.error}</p>
        <div className="flex justify-end gap-2"><Button onClick={() => useExport.setState({ job: null })}>Change settings</Button><Button look="primary" onClick={() => startExport(id, name, doc, job.o)}><RotateCcw className="size-4" />Try again</Button></div>
      </div>}
    </Dialog>
  );

  const label = "mb-1.5 text-[13px] font-medium";
  return (
    <Dialog title="Export" onClose={onClose}>
      <div className="space-y-5">
        <div><div className={label}>Format</div><div className="grid grid-cols-4 gap-1.5">{formats.map((f) => <button key={f} type="button" aria-pressed={o.format === f} onClick={() => set({ format: f as ExportOptions["format"], ...(f === "gif" ? { height: 480, fps: 15 } : gif ? { height: Math.min(1080, short), fps: doc.fps } : {}) })} className={cx("rounded-lg py-2 text-[13px] font-medium", o.format === f ? "bg-accent text-accent-ink" : "bg-raised hover:bg-hover")}>{f === "png" && !photo ? "PNG frame" : f.toUpperCase()}</button>)}</div></div>
        {!sound && <div><div className={label}>Size <span className="ml-1 font-mono text-[12px] font-normal text-muted">{size.width} × {size.height}</span></div><Segmented label="Size" value={String(o.height)} onChange={(v) => set({ height: +v })} options={sizes.map(([h, l]) => ({ value: String(h), label: l }))} /></div>}
        {(video || gif) && <Row label="Frame rate"><Select aria-label="Frame rate" value={o.fps} onChange={(e) => set({ fps: +e.target.value })}>{(gif ? [10, 15, 20, 25] : [24, 25, 30, 50, 60]).map((f) => <option key={f} value={f}>{f} fps</option>)}</Select></Row>}
        {(video || o.format === "jpg" || o.format === "webp" || o.format === "mp3") && <div><div className={label}>Quality</div><Segmented label="Quality" value={o.quality!} onChange={(quality) => set({ quality })} options={[{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }]} /></div>}
        {(o.format === "png" || o.format === "webp") && <Toggle label="Transparent background" checked={!!o.transparent} onChange={(transparent) => set({ transparent })} />}
        {still && !photo && <p className="text-[13px] text-muted">Saves the frame at the playhead.</p>}
        <div className="flex items-center justify-between border-t border-line pt-4">
          <span className="text-[13px] text-muted">{guess ? `${time(dur)} long, about ${bytes(guess)}` : !still ? `${time(dur)} long` : ""}</span>
          <Button look="primary" disabled={!still && !dur} onClick={() => startExport(id, name, doc, { ...o, time: photo ? 0 : useEditor.getState().time })}><Download className="size-4" />Export</Button>
        </div>
      </div>
    </Dialog>
  );
}
