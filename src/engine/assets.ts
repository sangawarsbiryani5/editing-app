import type { AssetInfo } from "@/lib/types";
import { parseCube, type Lut } from "./adjust";
import type { Picture } from "./render";

export const fileUrl = (a: Pick<AssetInfo, "id">, v?: string) => `/api/assets/${a.id}/file${v ? `?v=${v}` : ""}`;
/** Light version while editing, full quality for export. */
export const editUrl = (a: AssetInfo) => fileUrl(a, ["proxy", "preview", "master"].find((v) => a.variants.includes(v)));
export const fullUrl = (a: AssetInfo) => fileUrl(a, a.variants.includes("master") ? "master" : undefined);
export const posterUrl = (a: AssetInfo) => (a.variants.includes("poster") ? fileUrl(a, "poster") : null);

export async function loadImage(url: string): Promise<Picture> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return { image: img, width: img.naturalWidth, height: img.naturalHeight };
}

export async function loadLut(a: AssetInfo): Promise<Lut> {
  const r = await fetch(fileUrl(a));
  if (!r.ok) throw new Error(`Could not load ${a.name}`);
  return parseCube(await r.text());
}
