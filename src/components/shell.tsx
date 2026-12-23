"use client";
import { Clapperboard, Download, Folder, Home, LayoutTemplate, LogOut, Menu, Moon, Palette, Plus, Settings, Sparkles, Sun, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { loadBrand } from "@/lib/brand-kit";
import { useLibrary } from "@/lib/library";
import { Logo } from "./logo";
import { NewProject, useNewProject } from "./new-project";
import { Button, cx, IconButton, Soon } from "./ui";

const NAV: ([string, string, typeof Home, boolean?] | null)[] = [
  ["/", "Home", Home], ["/projects", "My projects", Folder], ["/templates", "Templates", LayoutTemplate], ["/uploads", "Uploads", Upload], ["/brand", "Brand kit", Palette], ["/exports", "Export history", Download], null,
  ["/ai-images", "AI images", Sparkles, true], ["/ai-video", "AI video tools", Clapperboard, true], null, ["/trash", "Trash", Trash2], ["/settings", "Settings", Settings],
];

export function setTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
  void api("me", { method: "PATCH", body: { settings: { theme } } }).catch(() => {});
}

export function Shell({ name, children }: { name: string; children: React.ReactNode }) {
  const path = usePathname(), [open, setOpen] = useState(false), [dark, setDark] = useState(true), make = useNewProject();
  useEffect(() => { setDark(document.documentElement.dataset.theme !== "light"); useLibrary.getState().refresh().catch(() => {}); void loadBrand(); }, []);
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="min-h-dvh min-[900px]:pl-60">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-panel px-3 min-[900px]:hidden"><IconButton label="Menu" onClick={() => setOpen(!open)}><Menu /></IconButton><Logo /><Button look="primary" size="sm" className="ml-auto" onClick={() => make.open()}><Plus className="size-4" />New</Button></header>
      {open && <div className="fixed inset-0 z-30 bg-black/50 min-[900px]:hidden" onClick={() => setOpen(false)} />}
      <nav aria-label="Main" className={cx("fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-panel px-3 py-4 transition-transform", !open && "max-[899px]:-translate-x-full")}>
        <Link href="/" className="px-2"><Logo /></Link>
        <Button look="primary" className="mt-6" onClick={() => make.open()}><Plus className="size-4" />New project</Button>
        <ul className="mt-5 flex-1 space-y-0.5 overflow-y-auto">
          {NAV.map((n, i) => n ? <li key={n[0]}><Link href={n[0]} aria-current={path === n[0] ? "page" : undefined} className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-2 font-medium", path === n[0] ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink")}>{((I) => <I className="size-[18px]" />)(n[2])}<span className="flex-1">{n[1]}</span>{n[3] && <Soon>Soon</Soon>}</Link></li> : <li key={i} className="!my-3 h-px bg-line" />)}
        </ul>
        <div className="flex items-center gap-1 border-t border-line pt-3">
          <span className="flex-1 truncate px-2 text-[13px] font-medium">{name}</span>
          <IconButton label={dark ? "Use light theme" : "Use dark theme"} onClick={() => { setTheme(dark ? "light" : "dark"); setDark(!dark); }}>{dark ? <Sun /> : <Moon />}</IconButton>
          <IconButton label="Sign out" onClick={async () => { await api("auth/logout", { method: "POST" }).catch(() => {}); location.href = "/login"; }}><LogOut /></IconButton>
        </div>
      </nav>
      <main className="mx-auto max-w-[1240px] px-4 py-7 min-[900px]:px-9 min-[900px]:py-9">{children}</main>
      <NewProject />
    </div>
  );
}
