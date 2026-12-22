import { create } from "zustand";

type Toast = { id: number; text: string; kind: "info" | "error" | "ok" };
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let n = 0;

export function toast(text: string, kind: Toast["kind"] = "info") {
  const id = ++n;
  if (useToasts.getState().list.some((t) => t.text === text)) return;
  useToasts.setState((s) => ({ list: [...s.list.slice(-3), { id, text, kind }] }));
  setTimeout(() => dismissToast(id), kind === "error" ? 8000 : 3500);
}
export const dismissToast = (id: number) => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) }));
