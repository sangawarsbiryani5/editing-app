export type SizePreset = { id: string; name: string; w: number; h: number; kind: "video" | "photo" | "both" };
export const SIZES: SizePreset[] = [
  { id: "reel", name: "Instagram Reel", w: 1080, h: 1920, kind: "video" },
  { id: "story", name: "Instagram Story", w: 1080, h: 1920, kind: "both" },
  { id: "post", name: "Instagram Post", w: 1080, h: 1080, kind: "both" },
  { id: "youtube", name: "YouTube Video", w: 1920, h: 1080, kind: "video" },
  { id: "shorts", name: "YouTube Shorts", w: 1080, h: 1920, kind: "video" },
  { id: "thumb", name: "YouTube Thumbnail", w: 1280, h: 720, kind: "photo" },
  { id: "fbcover", name: "Facebook Cover", w: 1640, h: 624, kind: "photo" },
  { id: "fbpost", name: "Facebook Post", w: 1200, h: 630, kind: "both" },
  { id: "linkedin", name: "LinkedIn Post", w: 1200, h: 1200, kind: "both" },
];
