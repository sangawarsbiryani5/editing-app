"use client";
import { ArrowLeft, Blend, Brush, Check, CircleAlert, Cloud, CloudOff, Download, Frame, Image as ImageIcon, Keyboard, Layers, LayoutTemplate, Loader2, Music, PanelRight, Redo2, Shapes, SlidersHorizontal, Sparkles, Type, Undo2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, cx, Dialog, IconButton } from "@/components/ui";
import { Mark } from "@/components/logo";
import { isPhoto } from "@/engine/ops";
import { snapToFrame, docDuration } from "@/engine/timing";
import { loadBrand } from "@/lib/brand-kit";
import { useLibrary } from "@/lib/library";
import { toast } from "@/lib/toast";
import { ExportDialog, useExport } from "./export-dialog";
import { Inspector } from "./inspector";
import { SidePanel } from "./panels";
import { endCrop, Stage, usePreviewDoc } from "./stage";
import { answerRecovery, copy, cut, edit, ensurePlayer, keepMine, openProject, paste, player, redo, rename, saveNow, saveThumbnail, seek, select, setProp, takeTheirs, undo, useEditor, type Panel } from "./store";
import { duplicateSelected, fitTimeline, removeSelected, splitAtPlayhead, Timeline } from "./timeline";
import { findClip } from "@/engine/ops";

const VIDEO: [Panel, string, typeof Music][] = [["media", "Media", ImageIcon], ["audio", "Audio", Music], ["text", "Text", Type], ["elements", "Elements", Shapes], ["filters", "Filters", Sparkles], ["transitions", "Transitions", Blend], ["templates", "Templates", LayoutTemplate], ["canvas", "Canvas", Frame]];
const PHOTO: [Panel, string, typeof Music][] = [["media", "Media", ImageIcon], ["layers", "Layers", Layers], ["text", "Text", Type], ["elements", "Elements", Shapes], ["filters", "Filters", Sparkles], ["retouch", "Retouch", Wand2], ["draw", "Draw", Brush], ["templates", "Templates", LayoutTemplate], ["canvas", "Canvas", Frame]];

export function Editor({ id }: { id: string }) {
  const ready = useEditor((s) => s.ready && s.id === id), [error, setError] = useState("");
  useEffect(() => {
    openProject(id).catch((e) => setError(e.message));
    useLibrary.getState().refresh().catch(() => {});
    void loadBrand();
    // The editor stays dark in both themes, so colours on the canvas are judged against the same surround.
    const root = document.documentElement, was = root.dataset.theme;
    root.dataset.theme = "dark";
    return () => { if (was) root.dataset.theme = was; };
  }, [id]);
  if (error) return <div className="grid h-dvh place-items-center bg-bg text-ink"><div className="space-y-4 text-center"><p className="text-lg font-semibold">This project could not be opened</p><p className="text-muted">{error}</p><Button onClick={() => (location.href = "/projects")}>Back to projects</Button></div></div>;
  if (!ready) return <div className="grid h-dvh place-items-center bg-bg text-muted"><Loader2 className="size-6 animate-spin" aria-label="Opening project" /></div>;
  return <Workspace />;
}

function Workspace() {
  const photo = useEditor((s) => isPhoto(s.doc)), panel = useEditor((s) => s.panel), inspector = useEditor((s) => s.inspector), exporting = useEditor((s) => s.exporting), save = useEditor((s) => s.save), recover = useEditor((s) => s.recover), [keys, setKeys] = useState(false);
  usePlayer();
  useShortcuts(() => setKeys(true));
  useEffect(() => { if (!photo) requestAnimationFrame(fitTimeline); }, [photo]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (useExport.getState().job?.status === "running" || !["saved"].includes(useEditor.getState().save) || useLibrary.getState().uploads.some((u) => !u.error)) e.preventDefault(); };
    const hide = () => { if (document.visibilityState === "hidden") void saveNow(); };
    addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => (removeEventListener("beforeunload", warn), document.removeEventListener("visibilitychange", hide));
  }, []);
  const toggle = (p: Panel) => { useEditor.setState({ panel: panel === p ? null : p, tool: "select", ...(innerWidth < 900 ? { inspector: false } : {}) }); };
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-ink">
      <TopBar onKeys={() => setKeys(true)} />
      <div className="relative flex min-h-0 flex-1 max-[899px]:flex-col-reverse">
        <nav aria-label="Tools" className="z-20 flex shrink-0 border-line bg-panel max-[899px]:overflow-x-auto max-[899px]:border-t min-[900px]:w-[72px] min-[900px]:flex-col min-[900px]:overflow-y-auto min-[900px]:border-r min-[900px]:py-1.5">
          {(photo ? PHOTO : VIDEO).map(([p, l, Icon]) => (
            <button key={p} type="button" aria-pressed={panel === p} onClick={() => toggle(p)} className={cx("grid shrink-0 place-items-center gap-1 px-1 py-2 text-[11px] font-medium max-[899px]:w-[68px] min-[900px]:mx-1.5 min-[900px]:rounded-lg", panel === p ? "bg-raised text-ink [&_svg]:text-accent" : "text-muted hover:text-ink")}><Icon className="size-[19px]" />{l}</button>
          ))}
        </nav>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex min-h-0 flex-1">
            {panel && <aside aria-label={panel} className="z-10 flex w-[292px] shrink-0 flex-col border-r border-line bg-panel max-[899px]:absolute max-[899px]:inset-y-0 max-[899px]:left-0 max-[899px]:w-[min(340px,88vw)] max-[899px]:shadow-2xl"><SidePanel panel={panel} /></aside>}
            <Stage />
            {inspector && <aside aria-label="Properties" className="z-10 w-[296px] shrink-0 overflow-y-auto border-l border-line bg-panel max-[899px]:absolute max-[899px]:inset-y-0 max-[899px]:right-0 max-[899px]:w-[min(320px,86vw)] max-[899px]:shadow-2xl"><Inspector /></aside>}
          </div>
          {!photo && <Timeline />}
        </div>
      </div>
      {exporting && <ExportDialog onClose={() => useEditor.setState({ exporting: false })} />}
      {keys && <KeysDialog onClose={() => setKeys(false)} />}
      {recover && <Dialog title="Unsaved changes found" onClose={() => answerRecovery(false)}>
        <p className="text-muted">This device has changes that were never saved, and the project has been saved from somewhere else since. You can switch to the unsaved version and undo it if it is not what you want.</p>
        <div className="mt-6 flex justify-end gap-2"><Button onClick={() => answerRecovery(false)}>Discard them</Button><Button look="primary" onClick={() => answerRecovery(true)}>Use the unsaved version</Button></div>
      </Dialog>}
      {save === "conflict" && <Dialog title="This project changed somewhere else" onClose={() => {}}>
        <p className="text-muted">Another tab or device saved a newer version. Choose which one to keep. The other one is replaced.</p>
        <div className="mt-6 flex justify-end gap-2"><Button onClick={() => takeTheirs()}>Load the newer version</Button><Button look="primary" onClick={() => keepMine().catch((e) => toast(e.message, "error"))}>Keep what is here</Button></div>
      </Dialog>}
    </div>
  );
}

function usePlayer() {
  const doc = usePreviewDoc(), assets = useLibrary((s) => s.assets);
  useEffect(() => () => { player.current?.destroy(); player.current = null; }, []);
  useEffect(() => { ensurePlayer().setDoc(doc, assets); }, [doc, assets]);
}

const SAVE = { saved: [Check, "Saved"], dirty: [Cloud, "Unsaved changes"], saving: [Loader2, "Saving"], offline: [CloudOff, "Offline. Changes are kept on this device"], conflict: [CircleAlert, "Needs your choice"] } as const;

function TopBar({ onKeys }: { onKeys: () => void }) {
  const { name, save, past, future, doc } = useEditor(), router = useRouter(), job = useExport((s) => s.job), [Icon, text] = SAVE[save], [draft, setDraft] = useState<string | null>(null), [leaving, setLeaving] = useState(false);
  const leave = async () => { setLeaving(true); player.current?.pause(); await saveNow(); await saveThumbnail(); router.push("/projects"); };
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
      <button type="button" onClick={leave} aria-label="Back to projects" title="Back to projects" className="group flex items-center gap-1 rounded-lg p-1 pr-2 hover:bg-raised">{leaving ? <Loader2 className="size-7 animate-spin p-1" /> : <><ArrowLeft className="size-4 text-muted group-hover:text-ink" /><Mark className="size-6" /></>}</button>
      <input aria-label="Project name" className="min-w-0 max-w-64 flex-1 truncate rounded-md bg-transparent px-2 py-1 text-[14px] font-semibold hover:bg-raised focus:bg-raised focus:outline-none" value={draft ?? name} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== null) void rename(draft); setDraft(null); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      <button type="button" onClick={() => saveNow(save === "saved")} title={`${text}. Ctrl+S saves now`} className={cx("flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] hover:bg-raised", save === "offline" || save === "conflict" ? "text-danger" : "text-muted")} data-testid="save-state" data-state={save}><Icon className={cx("size-4", save === "saving" && "animate-spin")} /><span className="hidden lg:inline">{text}</span></button>
      <div className="mx-auto flex">
        <IconButton label="Undo (Ctrl+Z)" disabled={!past.length} onClick={undo}><Undo2 /></IconButton>
        <IconButton label="Redo (Ctrl+Shift+Z)" disabled={!future.length} onClick={redo}><Redo2 /></IconButton>
      </div>
      <span className="mr-2 hidden font-mono text-[12px] text-muted lg:block">{doc.width} × {doc.height}</span>
      <IconButton label="Keyboard shortcuts (?)" className="max-[899px]:hidden" onClick={onKeys}><Keyboard /></IconButton>
      <IconButton label="Properties panel" onClick={() => useEditor.setState((s) => ({ inspector: !s.inspector, ...(innerWidth < 900 ? { panel: null } : {}) }))}>{innerWidth < 900 ? <SlidersHorizontal /> : <PanelRight />}</IconButton>
      <Button look="primary" size="sm" className="ml-1" onClick={() => { player.current?.pause(); if (useEditor.getState().crop) endCrop(true); useEditor.setState({ exporting: true }); }}>{job?.status === "running" ? <><Loader2 className="size-4 animate-spin" />{Math.round(job.done * 100)}%</> : <><Download className="size-4" />Export</>}</Button>
    </header>
  );
}

const KEYS: [string, string][] = [["Space", "Play or pause"], ["S", "Split at the playhead"], ["Delete", "Delete the selection"], ["Shift + Delete", "Delete and close the gap"], ["Ctrl + Z", "Undo"], ["Ctrl + Shift + Z", "Redo"], ["Ctrl + S", "Save now"], ["Ctrl + C, X, V", "Copy, cut, paste"], ["Ctrl + D", "Duplicate"], ["Ctrl + A", "Select everything"], ["Left, Right", "Move one frame, or nudge in a photo"], ["Shift + Left, Right", "Move one second, or nudge by 10"], ["Home, End", "Go to the start or end"], ["Ctrl + wheel", "Zoom the canvas or timeline"], ["Shift + click", "Add to the selection"], ["Alt + drag", "Move without snapping"], ["Esc", "Clear the selection or leave a tool"]];
const KeysDialog = ({ onClose }: { onClose: () => void }) => <Dialog title="Keyboard shortcuts" onClose={onClose}><dl className="space-y-1.5">{KEYS.map(([k, t]) => <div key={k} className="flex justify-between gap-4 text-[13.5px]"><dt className="text-muted">{t}</dt><dd className="font-mono text-[12px]">{k}</dd></div>)}</dl></Dialog>;

function useShortcuts(help: () => void) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.matches?.("input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable]"), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), s = useEditor.getState();
      if (document.querySelector("dialog[open]")) return;
      if (mod && k === "s") return e.preventDefault(), void saveNow(true);
      if (typing) return;
      const photo = isPhoto(s.doc), go = (f: () => unknown) => (e.preventDefault(), void f());
      if (mod) {
        if (k === "z") return go(e.shiftKey ? redo : undo);
        if (k === "y") return go(redo);
        if (k === "d") return go(duplicateSelected);
        if (k === "a") return go(() => select(s.doc.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id))));
        if (k === "x") return go(cut);
        if (k === "v") return go(paste);
        if (k === "c" && !getSelection()?.toString()) return go(copy);
        return;
      }
      if (e.altKey) return;
      if (k === "?") return go(help);
      if (k === "escape") return go(() => (s.crop ? endCrop(false) : s.tool !== "select" || s.onPick ? useEditor.setState({ tool: "select", onPick: null }) : select(null)));
      if (k === "enter" && s.crop) return go(() => endCrop(true));
      if (k === "delete" || k === "backspace") return go(() => removeSelected(e.shiftKey));
      if (k.startsWith("arrow") && (photo || k === "arrowup" || k === "arrowdown") && s.sel.length) {
        if (el.matches?.("[type=range]")) return;
        const n = e.shiftKey ? 10 : 1, dx = k === "arrowleft" ? -n : k === "arrowright" ? n : 0, dy = k === "arrowup" ? -n : k === "arrowdown" ? n : 0;
        return go(() => edit((d) => s.sel.forEach((id) => { const f = findClip(d, id); if (f && !f.tr.locked) setProp(f.c, "x", f.c.x + dx), setProp(f.c, "y", f.c.y + dy); }), "nudge"));
      }
      if (photo) return;
      if (k === " ") { if (el.tagName === "BUTTON") el.blur(); return go(() => (s.playing ? player.current?.pause() : player.current?.play())); }
      if (k === "s") return go(splitAtPlayhead);
      if (k === "home") return go(() => seek(0));
      if (k === "end") return go(() => seek(docDuration(s.doc)));
      if ((k === "arrowleft" || k === "arrowright") && !el.matches?.("[type=range]")) return go(() => { player.current?.pause(); seek(snapToFrame(s.time, s.doc.fps) + (k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 1 : 1 / s.doc.fps)); });
    };
    // Buttons react to the space bar on key-up, which would press them again after play has started.
    const up = (e: KeyboardEvent) => { if (e.key === " " && (e.target as HTMLElement).tagName === "BUTTON" && !document.querySelector("dialog[open]") && !isPhoto(useEditor.getState().doc)) e.preventDefault(); };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    return () => (removeEventListener("keydown", down), removeEventListener("keyup", up));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
