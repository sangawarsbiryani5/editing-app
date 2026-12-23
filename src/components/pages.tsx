"use client";
import { Download, Film, Image as ImageIcon, Music, Pencil, Plus, Search, SlidersHorizontal, Trash2, Type, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { posterUrl, editUrl, fileUrl } from "@/engine/assets";
import { FONTS } from "@/engine/text";
import { UploadButton, UploadList } from "@/editor/panels";
import { api } from "@/lib/api";
import { APP_NAME } from "@/lib/brand";
import { saveBrand, useBrand } from "@/lib/brand-kit";
import { useLibrary } from "@/lib/library";
import { CATEGORIES, TEMPLATES, type Template } from "@/lib/templates";
import { toast } from "@/lib/toast";
import type { AssetInfo, BrandKit, ExportInfo, Me } from "@/lib/types";
import { bytes } from "@/lib/upload";
import { useCreate, useNewProject } from "./new-project";
import { ago, Grid, PageTitle, ProjectCard, useProjects } from "./projects";
import { setTheme } from "./shell";
import { TemplateArt } from "./template-card";
import { Button, ButtonLink, ColorInput, Confirm, cx, Dialog, Empty, Field, IconButton, Input, Segmented, Select, Soon } from "./ui";

export function HomePage() {
  const { list, load } = useProjects(), open = useNewProject((s) => s.open), { fromAsset, fromTemplate, busy } = useCreate(), [over, setOver] = useState(false), recent = list?.filter((p) => !p.deletedAt).slice(0, 8);
  const drop = async (files: Iterable<File>) => { const l = await useLibrary.getState().add([...files]), first = l.find((a) => a.status === "ready" && a.kind !== "lut"); if (first) void fromAsset(first); };
  return <>
    <section onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void drop(e.dataTransfer.files); }} className={cx("rounded-2xl border bg-panel p-5 sm:p-7", over ? "border-accent" : "border-line")}>
      <h1 className="text-[26px] font-bold tracking-tight">What are you making?</h1>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {([["video", "Video editor", "Cut clips on a timeline, add sound, titles and transitions", Film, "bg-[#1f5a61]"], ["photo", "Photo editor", "Adjust, retouch and design with layers", ImageIcon, "bg-[#54408f]"]] as const).map(([k, t, d, I, tone]) => (
          <button key={k} type="button" onClick={() => open(k)} className="flex items-center gap-4 rounded-xl border border-line bg-bg p-4 text-left hover:border-accent"><span className={cx("grid size-12 shrink-0 place-items-center rounded-lg text-white", tone)}><I className="size-6" /></span><span><span className="block text-[16px] font-semibold">{t}</span><span className="text-[13.5px] text-muted">{d}</span></span></button>
        ))}
      </div>
      <div className="mt-4 empty:hidden"><UploadList /></div>
      <p className="mt-4 text-[13.5px] text-muted">You can also drop a video or picture here to open it right away.</p>
    </section>
    {!!recent?.length && <section className="mt-10"><div className="mb-4 flex items-baseline justify-between"><h2 className="text-lg font-semibold">Recent projects</h2><Link href="/projects" className="text-[13.5px] font-medium text-accent-text">See all</Link></div><Grid>{recent.map((p) => <ProjectCard key={p.id} p={p} reload={load} />)}</Grid></section>}
    <section className="mt-10"><div className="mb-4 flex items-baseline justify-between"><h2 className="text-lg font-semibold">Start from a template</h2><Link href="/templates" className="text-[13.5px] font-medium text-accent-text">See all</Link></div>
      <div className="flex gap-4 overflow-x-auto pb-3">{TEMPLATES.slice(0, 9).map((t) => <button key={t.id} type="button" disabled={!!busy} title={t.name} onClick={() => fromTemplate(t)} className="shrink-0 overflow-hidden rounded-xl outline-offset-2 hover:outline-2 hover:outline-accent" style={{ width: (220 * t.w) / t.h }}><TemplateArt t={t} width={Math.round((440 * t.w) / t.h)} /></button>)}</div>
    </section>
  </>;
}

export function TemplatesPage() {
  const [q, setQ] = useState(""), [cat, setCat] = useState(""), [pick, setPick] = useState<Template | null>(null), { fromTemplate, busy } = useCreate();
  const list = TEMPLATES.filter((t) => (!cat || t.categories.includes(cat as never)) && `${t.name} ${t.tags} ${t.categories.join(" ")}`.toLowerCase().includes(q.toLowerCase().trim()));
  return <>
    <PageTitle title="Templates" />
    <div className="relative mb-4"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input aria-label="Search templates" placeholder="Search, for example wedding, sale or food" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="mb-7 flex flex-wrap gap-1.5">{["", ...CATEGORIES].map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cx("rounded-full px-3 py-1.5 text-[13px] font-medium", cat === c ? "bg-accent text-accent-ink" : "bg-raised hover:bg-hover")}>{c || "All"}</button>)}</div>
    {list.length ? <div className="columns-2 gap-4 sm:columns-3 lg:columns-4">{list.map((t) => <button key={t.id} type="button" onClick={() => setPick(t)} className="group mb-5 block w-full break-inside-avoid text-left"><span className="block overflow-hidden rounded-xl outline-offset-2 group-hover:outline-2 group-hover:outline-accent"><TemplateArt t={t} width={400} /></span><span className="mt-2 block font-semibold">{t.name}</span><span className="text-[12.5px] text-muted">{t.kind === "video" ? "Video" : "Design"}, {t.w} × {t.h}</span></button>)}</div> : <Empty title="No template matches">Try another word or category.</Empty>}
    {pick && <Dialog title={pick.name} onClose={() => setPick(null)} wide><div className="grid gap-6 sm:grid-cols-[1fr_220px]"><div className="grid place-items-center rounded-xl bg-bg p-4"><div style={{ width: `min(100%, calc(56dvh * ${pick.w / pick.h}))` }}><TemplateArt t={pick} width={720} /></div></div><div className="space-y-4"><p className="text-muted">{pick.categories.join(", ")}</p><p className="font-mono text-[13px]">{pick.w} × {pick.h}</p><p className="text-[13.5px] text-muted">Text, colours, pictures and timing can all be changed.{pick.kind === "video" && " Hover to play."}</p><Button look="primary" size="lg" className="w-full" busy={busy === pick.id} onClick={() => fromTemplate(pick)}>Use template</Button></div></div></Dialog>}
  </>;
}

export function UploadsPage() {
  const assets = useLibrary((s) => s.assets), loaded = useLibrary((s) => s.loaded), [q, setQ] = useState(""), [kind, setKind] = useState<"all" | AssetInfo["kind"]>("all"), [kill, setKill] = useState<AssetInfo | null>(null), [over, setOver] = useState(false), [view, setView] = useState<AssetInfo | null>(null), { fromAsset } = useCreate();
  const list = [...assets.values()].filter((a) => (kind === "all" || a.kind === kind) && a.name.toLowerCase().includes(q.toLowerCase().trim()));
  return (
    <div onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={(e) => e.target === e.currentTarget && setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void useLibrary.getState().add([...e.dataTransfer.files]); }} className={cx("rounded-2xl", over && "outline-2 outline-offset-8 outline-dashed outline-accent")}>
      <PageTitle title="Uploads"><div className="w-36"><UploadButton /></div></PageTitle>
      <div className="mb-6 flex flex-wrap gap-3"><div className="relative min-w-52 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input aria-label="Search uploads" placeholder="Search uploads" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div><div className="w-80"><Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "video", label: "Video" }, { value: "image", label: "Pictures" }, { value: "audio", label: "Audio" }, { value: "lut", label: "LUTs" }]} /></div></div>
      <div className="mb-6 space-y-2 empty:hidden"><UploadList /></div>
      {loaded && !list.length ? <Empty title={assets.size ? "Nothing matches" : "No files yet"}>{!assets.size && "Drop video, pictures or music here. Large files upload in parts and pick up where they stopped if the connection drops."}</Empty> :
        <Grid>{list.map((a) => { const I = a.kind === "audio" ? Music : a.kind === "lut" ? SlidersHorizontal : a.kind === "video" ? Film : ImageIcon; return (
          <article key={a.id}><button type="button" disabled={a.status !== "ready" || a.kind === "lut"} onClick={() => setView(a)} aria-label={`Preview ${a.name}`} className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl border border-line bg-raised enabled:hover:ring-2 enabled:hover:ring-accent">{posterUrl(a) ? <img src={posterUrl(a)!} alt="" loading="lazy" className="size-full object-contain" /> : <I className="size-8 text-muted" />}</button>
            <div className="mt-2 flex items-start"><div className="min-w-0 flex-1"><h3 className="truncate font-medium" title={a.name}>{a.name}</h3><p className={cx("text-[12.5px]", a.status === "failed" ? "text-danger" : "text-muted")}>{a.status === "ready" ? `${bytes(a.size)}${a.width ? `, ${a.width} × ${a.height}` : ""}` : a.status === "failed" ? a.error : "Preparing"}</p></div><IconButton label={`Delete ${a.name}`} onClick={() => setKill(a)}><Trash2 /></IconButton></div></article>
        ); })}</Grid>}
      <p className="mt-10 text-[13px] text-muted">Stock photos, stock video and a music library <Soon /></p>
      {view && <Dialog title={view.name} onClose={() => setView(null)} wide><div className="space-y-4">{view.kind === "video" ? <video src={editUrl(view)} controls className="max-h-[60dvh] w-full rounded-lg bg-black" /> : view.kind === "audio" ? <audio src={editUrl(view)} controls className="w-full" /> : <img src={editUrl(view)} alt={view.name} className="checker mx-auto max-h-[60dvh] rounded-lg" />}<div className="flex justify-end gap-2"><a href={fileUrl(view) + "?download"} className="inline-flex h-9.5 items-center gap-2 rounded-lg bg-raised px-4 font-medium hover:bg-hover"><Download className="size-4" />Original</a><Button look="primary" onClick={() => fromAsset(view)}><Pencil className="size-4" />Edit in a new project</Button></div></div></Dialog>}
      {kill && <Confirm title="Delete this file?" text={`"${kill.name}" will disappear from every project that uses it. This cannot be undone.`} action="Delete file" onClose={() => setKill(null)} onYes={() => useLibrary.getState().remove(kill.id).catch((e) => toast(e.message, "error"))} />}
    </div>
  );
}

export function BrandPage() {
  const saved = useBrand((s) => s.kit), assets = useLibrary((s) => s.assets), [kit, setKit] = useState<BrandKit | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { if (saved && !kit) setKit(saved); }, [saved, kit]);
  if (!kit) return <PageTitle title="Brand kit" />;
  const set = (p: Partial<BrandKit>) => setKit({ ...kit, ...p }), logo = kit.logoAssetId ? assets.get(kit.logoAssetId) : undefined, changed = JSON.stringify(kit) !== JSON.stringify(saved);
  return <>
    <PageTitle title="Brand kit"><Button look="primary" disabled={!changed} busy={busy} onClick={async () => { setBusy(true); try { await saveBrand(kit); toast("Brand kit saved", "ok"); } catch (e: any) { toast(e.message, "error"); } setBusy(false); }}>Save changes</Button></PageTitle>
    <div className="grid max-w-3xl gap-9">
      <section><h2 className="font-semibold">Colours</h2><p className="mb-3 text-[13.5px] text-muted">These come first in every colour picker in the editor.</p>
        <div className="flex flex-wrap gap-2">{kit.colors.map((c, i) => <span key={i} className="flex items-center gap-0.5"><ColorInput label={`Brand colour ${i + 1}`} value={c} onChange={(v) => set({ colors: kit.colors.map((x, k) => (k === i ? v : x)) })} /><IconButton label="Remove colour" className="!size-6" onClick={() => set({ colors: kit.colors.filter((_, k) => k !== i) })}><X /></IconButton></span>)}{kit.colors.length < 24 && <Button size="sm" onClick={() => set({ colors: [...kit.colors, "#ffb224"] })}><Plus className="size-4" />Add colour</Button>}</div></section>
      <section><h2 className="mb-3 font-semibold">Fonts</h2><div className="grid gap-4 sm:grid-cols-2">{(["headingFont", "bodyFont"] as const).map((k) => <div key={k} className="rounded-xl border border-line bg-panel p-4"><div className="flex items-center justify-between"><span className="flex items-center gap-2 text-[13px] text-muted"><Type className="size-4" />{k === "headingFont" ? "Headings" : "Body"}</span><Select aria-label={k === "headingFont" ? "Heading font" : "Body font"} value={kit[k]} onChange={(e) => set({ [k]: e.target.value })}>{FONTS.map((f) => <option key={f.name}>{f.name}</option>)}</Select></div><p className="mt-4 truncate" style={{ fontFamily: `"${kit[k]}"`, fontSize: k === "headingFont" ? 28 : 16, fontWeight: k === "headingFont" ? 700 : 400 }}>The quick brown fox</p></div>)}</div></section>
      <section><h2 className="font-semibold">Logo</h2><p className="mb-3 text-[13.5px] text-muted">Use a PNG or SVG with a transparent background.</p><div className="flex items-center gap-4"><span className="checker grid size-28 place-items-center overflow-hidden rounded-xl">{logo && posterUrl(logo) && <img src={editUrl(logo)} alt="Your logo" className="size-full object-contain p-2" />}</span><div className="space-y-2"><UploadButton accept="image/*" label={logo ? "Replace logo" : "Upload logo"} onDone={([a]) => a?.status === "ready" && set({ logoAssetId: a.id })} />{logo && <Button size="sm" look="ghost" onClick={() => set({ logoAssetId: null })}>Remove</Button>}</div></div></section>
    </div>
  </>;
}

export function ExportsPage() {
  const [list, setList] = useState<ExportInfo[] | null>(null), load = () => api("exports").then((r) => setList(r.exports)).catch((e) => toast(e.message, "error"));
  useEffect(() => void load(), []);
  const LABEL = { done: "Ready", failed: "Failed", cancelled: "Cancelled", rendering: "Rendering" };
  return <>
    <PageTitle title="Export history" />
    {list && !list.length ? <Empty title="No exports yet">Finished videos and pictures are listed here, ready to download again.</Empty> : <ul className="divide-y divide-line rounded-xl border border-line bg-panel">{list?.map((e) => (
      <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"><span className="w-14 rounded-md bg-raised py-1 text-center font-mono text-[11.5px] uppercase">{e.format}</span>
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.projectName}</p><p className={cx("truncate text-[12.5px]", e.status === "failed" ? "text-danger" : "text-muted")}>{LABEL[e.status]}{e.error ? `: ${e.error}` : ""}, {ago(e.createdAt)}{e.size ? `, ${bytes(e.size)}` : ""}</p></div>
        {e.assetId ? <a href={`/api/assets/${e.assetId}/file?download`} className="inline-flex h-8 items-center gap-2 rounded-lg bg-raised px-3 text-[13px] font-medium hover:bg-hover"><Download className="size-4" />Download</a> : e.projectId && <ButtonLink size="sm" href={`/edit/${e.projectId}`}>Open project</ButtonLink>}
        <IconButton label="Remove from history" onClick={() => api(`exports/${e.id}`, { method: "DELETE" }).then(load, (x) => toast(x.message, "error"))}><Trash2 /></IconButton></li>
    ))}</ul>}
  </>;
}

export function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null), [name, setName] = useState(""), [pw, setPw] = useState({ currentPassword: "", newPassword: "" }), [theme, setT] = useState<"dark" | "light">("dark");
  useEffect(() => { api<Me>("me").then((m) => (setMe(m), setName(m.name), setT(m.settings.theme ?? "dark"))).catch((e) => toast(e.message, "error")); }, []);
  if (!me) return <PageTitle title="Settings" />;
  const send = (body: object, ok: string) => api("me", { method: "PATCH", body }).then(() => toast(ok, "ok"), (e) => { toast(e.message, "error"); throw e; });
  const card = "rounded-xl border border-line bg-panel p-5";
  return <>
    <PageTitle title="Settings" />
    <div className="grid max-w-2xl gap-5">
      <form className={cx(card, "space-y-4")} onSubmit={(e) => { e.preventDefault(); void send({ name }, "Profile saved").catch(() => {}); }}><h2 className="font-semibold">Profile</h2><Field label="Name"><Input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} /></Field><p className="text-[13.5px] text-muted">Signed in with {me.email ?? me.phone}</p><Button type="submit" disabled={name === me.name}>Save profile</Button></form>
      <section className={cx(card, "space-y-3")}><h2 className="font-semibold">Appearance</h2><Segmented label="Theme" value={theme} onChange={(t) => (setT(t), setTheme(t))} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} /><p className="text-[13.5px] text-muted">The editor is always dark so colours are easier to judge.</p></section>
      <section className={cx(card, "space-y-3")}><h2 className="font-semibold">Storage</h2><div className="h-2 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent" style={{ width: `${Math.min(100, (me.used / me.quota) * 100)}%` }} /></div><p className="text-[13.5px] text-muted">{bytes(me.used)} of {bytes(me.quota)} used</p></section>
      <form className={cx(card, "space-y-4")} onSubmit={(e) => { e.preventDefault(); void send(pw, "Password changed. Other devices were signed out.").then(() => { setPw({ currentPassword: "", newPassword: "" }); setMe({ ...me, hasPassword: true }); }).catch(() => {}); }}><h2 className="font-semibold">{me.hasPassword ? "Change password" : "Set a password"}</h2>{me.hasPassword && <Field label="Current password"><Input type="password" autoComplete="current-password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>}<Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" required minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field><Button type="submit">Save password</Button></form>
      <section className={cx(card, "flex items-center justify-between")}><div><h2 className="font-semibold">Plan and billing</h2><p className="text-[13.5px] text-muted">Every feature is open while plans are being built.</p></div><Soon /></section>
    </div>
  </>;
}

export function SoonPage({ title, items }: { title: string; items: string[] }) {
  return <><PageTitle title={title}><Soon /></PageTitle><p className="max-w-xl text-muted">These tools are not part of {APP_NAME} yet. They need an AI provider to be connected first, and nothing here is active until then.</p><ul className="mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">{items.map((i) => <li key={i} className="rounded-lg border border-dashed border-line px-4 py-3 text-muted">{i}</li>)}</ul></>;
}
