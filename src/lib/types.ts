export type AssetInfo = {
  id: string;
  kind: "video" | "image" | "audio" | "export" | "lut";
  name: string;
  mime: string;
  size: number;
  status: "uploading" | "processing" | "ready" | "failed";
  error: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  hasAudio: boolean;
  variants: string[];
  createdAt: string;
};

export type ProjectSummary = {
  id: string; kind: "video" | "photo"; name: string; width: number; height: number;
  updatedAt: string; deletedAt: string | null; thumbnail: string | null;
};

export type ExportInfo = {
  id: string; projectId: string | null; projectName: string; format: string; settings: Record<string, any>;
  status: "rendering" | "done" | "failed" | "cancelled"; error: string | null; assetId: string | null; size: number | null; createdAt: string;
};

export type BrandKit = { colors: string[]; headingFont: string; bodyFont: string; logoAssetId: string | null };

export type Me = {
  id: string; email: string | null; phone: string | null; name: string; plan: string; hasPassword: boolean;
  settings: { theme?: "dark" | "light" }; used: number; quota: number;
};
