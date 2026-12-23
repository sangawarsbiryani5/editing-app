"use client";
import { Copy, Film, Image as ImageIcon, MoreHorizontal, Pencil, RotateCcw, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { ProjectSummary } from "@/lib/types";
import { Button, Confirm, Dialog, Empty, IconButton, Input, Segmented, Select } from "./ui";
import { useNewProject } from "./new-project";

export const ago = (iso: string) => {
  const s = (Date.now() - +new Date(iso)) / 1000, f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return s < 60 ? "just now" : s < 3600 ? f.format(-Math.round(s / 60), "minute") : s < 86400 ? f.format(-Math.round(s / 3600), "hour") : s < 2592000 ? f.format(-Math.round(s / 86400), "day") : new Date(iso).toLocaleDateString();
};

export function useProjects() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const load = useCallback(() => api("projects").then((r) => setList(r.projects)).catch((e) => toast(e.message, "error")), []);
  useEffect(() => void load(), [load]);
  return { list, load };
}

export function ProjectCard({ p, reload }: { p: ProjectSummary; reload: () => void }) {
  const [menu, setMenu] = useState(false), [naming, setNaming] = useState<string | null>(null), [kill, setKill] = useState(false), trashed = !!p.deletedAt;
  const act = async (f: () => Promise<unknown>, done?: string) => { setMenu(false); try { await f(); if (done) toast(done, "ok"); reload(); } catch (e: any) { toast(e.message, "error"); } };
  const Icon = p.kind === "video" ? Film : ImageIcon;
  const art = <span className="grid aspect-[4/3] place-items-center overflow-hidden rounded-xl border border-line bg-raised">{p.thumbnail ? <img src={p.thumbnail} alt="" loading="lazy" className="size-full object-contain" /> : <Icon className="size-8 text-muted" />}</span>;
  const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-muted";
  return (
    <article className="group relative">
      {trashed ? art : <Link href={`/edit/${p.id}`} aria-label={`Open ${p.name}`} className="block rounded-xl transition-shadow hover:ring-2 hover:ring-accent">{art}</Link>}
      <div className="mt-2 flex items-start gap-1">
        <div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{p.name}</h3><p className="flex items-center gap-1.5 text-[12.5px] text-muted"><Icon className="size-3.5" />{trashed ? `Deleted ${ago(p.deletedAt!)}` : ago(p.updatedAt)}</p></div>
        {trashed ? <><IconButton label={`Restore ${p.name}`} onClick={() => act(() => api(`projects/${p.id}`, { method: "PATCH", body: { trashed: false } }), "Project restored")}><RotateCcw /></IconButton><IconButton label={`Delete ${p.name} forever`} onClick={() => setKill(true)}><Trash2 /></IconButton></>
        : <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenu(false)}>
          <IconButton label={`More for ${p.name}`} aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal /></IconButton>
          {menu && <div className="absolute right-0 top-9 z-20 w-44 rounded-lg border border-line bg-raised p-1 shadow-xl">
            <button type="button" className={item} onClick={() => (setMenu(false), setNaming(p.name))}><Pencil />Rename</button>
            <button type="button" className={item} onClick={() => act(() => api(`projects/${p.id}/duplicate`, { method: "POST" }))}><Copy />Duplicate</button>
            <button type="button" className={item} onClick={() => act(() => api(`projects/${p.id}`, { method: "PATCH", body: { trashed: true } }), "Moved to trash")}><Trash2 />Move to trash</button>
          </div>}
        </div>}
      </div>
      {naming !== null && <Dialog title="Rename project" onClose={() => setNaming(null)}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) void act(() => api(`projects/${p.id}`, { method: "PATCH", body: { name: naming } })), setNaming(null); }}><Input autoFocus aria-label="Project name" maxLength={120} value={naming} onChange={(e) => setNaming(e.target.value)} /><div className="flex justify-end"><Button type="submit" look="primary">Rename</Button></div></form></Dialog>}
      {kill && <Confirm title="Delete forever?" text={`"${p.name}" cannot be brought back after this. Your uploaded files stay.`} action="Delete forever" onClose={() => setKill(false)} onYes={() => act(() => api(`projects/${p.id}`, { method: "DELETE" }), "Project deleted")} />}
    </article>
  );
}

export const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">{children}</div>;
export const PageTitle = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h1 className="text-[26px] font-bold tracking-tight">{title}</h1>{children}</div>;

export function ProjectsPage({ trash }: { trash?: boolean }) {
  const { list, load } = useProjects(), [q, setQ] = useState(""), [kind, setKind] = useState<"all" | "video" | "photo">("all"), [sort, setSort] = useState("recent"), [kill, setKill] = useState(false), open = useNewProject((s) => s.open);
  const mine = list?.filter((p) => !!p.deletedAt === !!trash), shown = mine?.filter((p) => (kind === "all" || p.kind === kind) && p.name.toLowerCase().includes(q.toLowerCase().trim())).sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : 0));
  return <>
    <PageTitle title={trash ? "Trash" : "My projects"}>{trash && !!mine?.length && <Button look="danger" onClick={() => setKill(true)}>Empty trash</Button>}</PageTitle>
    {!!mine?.length && <div className="mb-6 flex flex-wrap gap-3"><div className="relative min-w-52 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted" /><Input aria-label="Search projects" placeholder="Search projects" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div><div className="w-56"><Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "video", label: "Video" }, { value: "photo", label: "Photo" }]} /></div><Select aria-label="Sort" className="!h-8" value={sort} onChange={(e) => setSort(e.target.value)}><option value="recent">Last edited</option><option value="name">Name</option></Select></div>}
    {!shown ? <Grid>{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[4/3] animate-pulse rounded-xl bg-raised" />)}</Grid> : shown.length ? <Grid>{shown.map((p) => <ProjectCard key={p.id} p={p} reload={load} />)}</Grid>
      : mine!.length ? <Empty title="Nothing matches your search" /> : trash ? <Empty title="Trash is empty">Projects you delete stay here until you remove them for good.</Empty> : <Empty title="No projects yet"><p>Start from a blank canvas, a template or one of your files.</p><Button look="primary" className="mt-4" onClick={() => open()}>New project</Button></Empty>}
    {kill && <Confirm title="Empty the trash?" text={`${mine!.length} projects will be removed for good.`} action="Empty trash" onClose={() => setKill(false)} onYes={async () => { for (const p of mine!) await api(`projects/${p.id}`, { method: "DELETE" }).catch((e) => toast(e.message, "error")); await load(); }} />}
  </>;
}
