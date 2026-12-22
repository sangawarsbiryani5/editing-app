"use client";
import { create } from "zustand";
import { api } from "./api";
import type { BrandKit } from "./types";

let asked = false;
export const useBrand = create<{ kit: BrandKit | null }>(() => ({ kit: null }));
export async function loadBrand() {
  if (asked) return;
  asked = true;
  try { useBrand.setState({ kit: await api<BrandKit>("brand") }); } catch { asked = false; }
}
export async function saveBrand(kit: BrandKit) {
  await api("brand", { method: "PUT", body: kit });
  useBrand.setState({ kit });
}
