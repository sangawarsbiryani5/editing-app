import { emptyDoc, newId } from "@/engine/ops";
import type { Clip, Doc, Fill, ShapeKind, TextStyle } from "@/engine/schema";
import { textHeight } from "@/engine/text";

export const CATEGORIES = [
  "Instagram Reels", "Instagram Stories", "YouTube Shorts", "YouTube Thumbnails", "YouTube Intros", "Facebook Posts", "Business Advertisements", "Restaurant Promotions",
  "Product Advertisements", "Birthday Invitations", "Wedding Videos", "Travel Videos", "Festival Greetings", "Corporate Presentations", "Marketing Posters",
] as const;

export type Template = { id: string; name: string; categories: (typeof CATEGORIES)[number][]; tags: string; kind: "video" | "photo"; w: number; h: number; /** Moment shown in the gallery */ at: number; build: () => Doc };

type Opts = Partial<Clip>;
const grad = (from: string, to: string, angle = 160): Fill => ({ type: "linear", angle, from, to });
const solid = (color: string): Fill => ({ type: "solid", color });

/** Places elements by fractions of the canvas. Each goes on its own layer, first one at the back. */
function board(kind: "video" | "photo", w: number, h: number, background: Fill) {
  const d = emptyDoc(kind, w, h);
  d.background = background;
  d.tracks = [];
  const put = (c: Clip) => {
    const text = c.type === "text", n = d.tracks.filter((t) => t.kind === (text ? "text" : "visual")).length + 1;
    d.tracks.push({ id: newId(), kind: text ? "text" : "visual", name: kind === "photo" ? c.name.slice(0, 80) : `${text ? "Text" : "Video"} ${n}`, clips: [c] });
  };
  const m = Math.min(w, h);
  return {
    d,
    /** size is a fraction of the short side */
    text(text: string, x: number, y: number, bw: number, size: number, s: Partial<TextStyle> = {}, o: Opts = {}) {
      const style: TextStyle = { font: "Poppins", weight: 800, color: "#ffffff", align: "center", lineHeight: 1.1, spacing: 0, ...s, text, size: Math.round(m * size) };
      put({ id: newId(), type: "text", name: text.split("\n")[0].slice(0, 60), start: 0, duration: 5, x: x * w, y: y * h, w: bw * w, h: textHeight(style, bw * w), text: style, ...o });
    },
    shape(kind: ShapeKind, x: number, y: number, bw: number, bh: number, fill: Fill, o: Opts = {}, extra: Partial<NonNullable<Clip["shape"]>> = {}) {
      put({ id: newId(), type: "shape", name: kind, start: 0, duration: 5, x: x * w, y: y * h, w: bw * w, h: bh * h, shape: { kind, fill, ...extra }, ...o });
    },
    /** A stand-in the person swaps for their own picture or video. */
    photo(x: number, y: number, bw: number, bh: number, a: string, b: string, o: Opts = {}, extra: Partial<NonNullable<Clip["shape"]>> = {}) {
      put({ id: newId(), type: "shape", name: SLOT, start: 0, duration: 5, x: x * w, y: y * h, w: bw * w, h: bh * h, shape: { kind: "rect", fill: grad(a, b, 145), ...extra }, ...o });
    },
    icon(icon: string, x: number, y: number, size: number, color: string, o: Opts = {}, weight = 1.75) {
      put({ id: newId(), type: "sticker", name: icon.replace(/-/g, " "), start: 0, duration: 5, x: x * w, y: y * h, w: size * m, h: size * m, sticker: { icon, color, weight }, ...o });
    },
  };
}
export const SLOT = "Your photo";
const enter = (kind: NonNullable<Clip["anim"]>["in"], start: number, total = 5, duration = 0.6): Opts => ({ start, duration: total - start, anim: { in: kind, out: "none", duration } });
const push = (from: number, to: number, dur: number): Opts => ({ keys: { scale: [{ t: 0, v: from, ease: "linear" }, { t: dur, v: to, ease: "linear" }] } });

export const TEMPLATES: Template[] = [
  { id: "biryani", name: "Today's special", categories: ["Restaurant Promotions", "Instagram Reels"], tags: "food biryani menu offer indian", kind: "video", w: 1080, h: 1920, at: 3, build() {
    const b = board("video", 1080, 1920, solid("#2a0d08"));
    b.photo(0.5, 0.34, 1, 0.68, "#c4541b", "#5c1a0a", push(1, 1.12, 6), {});
    b.shape("rect", 0.5, 0.79, 1, 0.42, grad("#2a0d08", "#4a1409", 180), { duration: 6 });
    b.shape("burst", 0.8, 0.565, 0.3, 0.169, solid("#ffc531"), { ...enter("pop", 1.4, 6), rotation: 8 });
    b.text("₹199\nonly", 0.8, 0.565, 0.3, 0.075, { font: "Baloo 2", color: "#4a1409", lineHeight: 0.95 }, { ...enter("pop", 1.5, 6), rotation: 8 });
    b.text("TODAY'S SPECIAL", 0.37, 0.622, 0.6, 0.042, { weight: 600, color: "#ffc531", spacing: 160, align: "left" }, enter("fade", 0.3, 6));
    b.text("Dum Biryani", 0.5, 0.735, 0.86, 0.155, { font: "Rozha One", weight: 400, color: "#fff3dc", align: "left", lineHeight: 0.98 }, enter("rise", 0.5, 6));
    b.text("Slow-cooked in a sealed handi", 0.5, 0.845, 0.86, 0.05, { font: "Mukta", weight: 400, color: "#f0cfae", align: "left" }, enter("rise", 0.9, 6));
    b.text("Order now  98765 43210", 0.5, 0.92, 0.86, 0.05, { font: "Mukta", weight: 700, color: "#2a0d08", bg: "#ffc531", bgPad: 26, bgRadius: 60 }, enter("rise", 2, 6));
    return b.d;
  } },
  { id: "menu-post", name: "New on the menu", categories: ["Restaurant Promotions", "Facebook Posts"], tags: "food cafe launch dish", kind: "photo", w: 1080, h: 1080, at: 0, build() {
    const b = board("photo", 1080, 1080, solid("#f3e9d8"));
    b.photo(0.68, 0.5, 0.64, 1, "#7d9b4e", "#2f4a26");
    b.shape("ellipse", 0.37, 0.5, 0.62, 0.62, solid("#f3e9d8"));
    b.text("New on\nthe menu", 0.32, 0.45, 0.5, 0.115, { font: "DM Serif Display", weight: 400, color: "#24351d", align: "left", lineHeight: 0.98 });
    b.text("Fresh, seasonal and made to order. Ask for it this week.", 0.285, 0.672, 0.43, 0.034, { font: "Lora", weight: 400, color: "#4e5b43", align: "left", lineHeight: 1.4 });
    b.icon("leaf", 0.115, 0.27, 0.09, "#7d9b4e");
    b.text("@yourrestaurant", 0.24, 0.93, 0.36, 0.03, { weight: 600, color: "#24351d", align: "left" });
    return b.d;
  } },
  { id: "hook", name: "Three quick tips", categories: ["Instagram Reels", "YouTube Shorts"], tags: "reel hook tips list creator", kind: "video", w: 1080, h: 1920, at: 1.6, build() {
    const b = board("video", 1080, 1920, solid("#d8ff3e"));
    b.text("3 things\nI wish\nI knew\nsooner", 0.5, 0.45, 0.86, 0.2, { font: "Archivo Black", weight: 400, color: "#111111", align: "left", lineHeight: 0.96, spacing: -30 }, { ...enter("words", 0, 2.5, 1.1) });
    b.shape("line", 0.27, 0.69, 0.4, 0.008, solid("#111111"), { ...enter("rise", 1, 2.5) });
    ["Start before you feel ready", "Finish small things daily", "Show your work early"].forEach((t, i) => {
      const at = 2.5 + i * 2;
      b.shape("rect", 0.5, 0.5, 1, 1, solid(["#111111", "#3b2bff", "#ff5a36"][i]), { start: at, duration: 2, transIn: { type: "slide-up", duration: 0.4 } });
      b.text(String(i + 1), 0.24, 0.3, 0.34, 0.42, { font: "Archivo Black", weight: 400, color: "#d8ff3e", align: "left" }, { start: at + 0.2, duration: 1.8, anim: { in: "pop", out: "none", duration: 0.4 } });
      b.text(t, 0.5, 0.54, 0.86, 0.125, { font: "Archivo Black", weight: 400, align: "left", lineHeight: 1.02, spacing: -20 }, { start: at + 0.35, duration: 1.65, anim: { in: "rise", out: "none", duration: 0.4 } });
    });
    return b.d;
  } },
  { id: "story-sale", name: "Weekend sale", categories: ["Instagram Stories", "Business Advertisements"], tags: "sale discount shop offer", kind: "photo", w: 1080, h: 1920, at: 0, build() {
    const b = board("photo", 1080, 1920, solid("#ff4a1c"));
    b.text("SALE", 0.5, 0.14, 1.1, 0.4, { font: "Anton", weight: 400, color: "#ffd9cc", spacing: -10 });
    b.photo(0.5, 0.505, 0.76, 0.45, "#ffd9cc", "#ff9a78", {}, { radius: 40 });
    b.text("Up to 50% off", 0.5, 0.79, 0.9, 0.125, { font: "Anton", weight: 400, upper: true });
    b.text("Saturday and Sunday, in store and online", 0.5, 0.86, 0.9, 0.038, { weight: 400, color: "#ffe9e2" });
    b.icon("arrow-down", 0.5, 0.94, 0.08, "#ffffff", {}, 2.5);
    return b.d;
  } },
  { id: "thumb-react", name: "Bold thumbnail", categories: ["YouTube Thumbnails"], tags: "youtube thumbnail bold clickable", kind: "photo", w: 1280, h: 720, at: 0, build() {
    const b = board("photo", 1280, 720, grad("#0b2bd6", "#061046", 120));
    b.shape("ellipse", 0.76, 0.6, 0.62, 1.1, { type: "radial", angle: 0, from: "#4c7bffcc", to: "#4c7bff00" });
    b.photo(0.77, 0.54, 0.4, 0.84, "#89a7ff", "#23358f", {}, { radius: 24, stroke: "#ffffff", strokeWidth: 10 });
    b.text("I tried it\nfor 30 days", 0.29, 0.4, 0.54, 0.2, { font: "Anton", weight: 400, align: "left", upper: true, lineHeight: 1.04, stroke: 8, strokeColor: "#061046" });
    b.text("HERE'S WHAT HAPPENED", 0.285, 0.78, 0.5, 0.075, { font: "Anton", weight: 400, color: "#061046", bg: "#ffe600", bgPad: 20, bgRadius: 6, align: "left" });
    return b.d;
  } },
  { id: "intro", name: "Channel intro", categories: ["YouTube Intros"], tags: "youtube intro opener channel logo", kind: "video", w: 1920, h: 1080, at: 2.4, build() {
    const b = board("video", 1920, 1080, solid("#0d0d10"));
    [["#ff4b3e", 0], ["#ffb224", 0.12], ["#1fa3b5", 0.24]].forEach(([c, t]) => b.shape("rect", 0.5, 0.5, 1, 1, solid(c as string), { start: t as number, duration: 0.6, transIn: { type: "wipe-right", duration: 0.35 }, transOut: { type: "wipe-right", duration: 0.2 } }));
    b.shape("rect", 0.5, 0.5, 1, 1, solid("#0d0d10"), { start: 0.6, duration: 3.4, transIn: { type: "iris", duration: 0.5 } });
    b.text("YOUR CHANNEL", 0.5, 0.47, 0.9, 0.19, { font: "Bebas Neue", weight: 400, spacing: 60 }, { start: 0.9, duration: 3.1, anim: { in: "blur", out: "fade", duration: 0.6 } });
    b.shape("line", 0.5, 0.585, 0.18, 0.008, solid("#ffb224"), { start: 1.3, duration: 2.7, anim: { in: "pop", out: "fade", duration: 0.5 } });
    b.text("New videos every week", 0.5, 0.66, 0.8, 0.045, { font: "Inter", weight: 400, color: "#b9b9c2" }, { start: 1.6, duration: 2.4, anim: { in: "rise", out: "fade", duration: 0.5 } });
    return b.d;
  } },
  { id: "product", name: "Product launch", categories: ["Product Advertisements", "Business Advertisements"], tags: "product launch shop ecommerce", kind: "video", w: 1080, h: 1080, at: 3, build() {
    const b = board("video", 1080, 1080, grad("#e8e4ff", "#b9b0f5", 170));
    b.shape("ellipse", 0.5, 0.47, 0.66, 0.66, solid("#ffffff"), { ...enter("pop", 0, 6, 0.8) });
    b.photo(0.5, 0.47, 0.4, 0.46, "#7a68e8", "#30247f", { ...enter("rise", 0.3, 6), shadow: { x: 0, y: 24, blur: 50, color: "#30247f66" } }, { radius: 40 });
    b.text("Meet the new one", 0.5, 0.09, 0.9, 0.075, { color: "#241a66" }, enter("words", 0.6, 6, 0.8));
    b.text("Lighter. Quieter. Lasts all day.", 0.5, 0.86, 0.9, 0.042, { weight: 400, color: "#3d327f" }, enter("fade", 1.4, 6));
    b.text("Shop now", 0.5, 0.94, 0.5, 0.036, { weight: 600, bg: "#241a66", bgPad: 20, bgRadius: 60 }, enter("rise", 2, 6));
    return b.d;
  } },
  { id: "birthday", name: "Birthday invite", categories: ["Birthday Invitations"], tags: "birthday party invitation celebration", kind: "photo", w: 1080, h: 1350, at: 0, build() {
    const b = board("photo", 1080, 1350, solid("#ffd84d"));
    [[0.1, 0.09, "#ff5fa2"], [0.9, 0.14, "#1fa3b5"], [0.06, 0.62, "#3b6cff"], [0.94, 0.7, "#ff5fa2"], [0.82, 0.95, "#ff4b3e"], [0.16, 0.95, "#1fa3b5"]].forEach(([x, y, c], i) => b.shape((["ellipse", "star", "triangle", "diamond", "ring", "heart"] as const)[i], x as number, y as number, 0.15, 0.12, solid(c as string), { rotation: i * 23 }));
    b.icon("cake", 0.5, 0.13, 0.17, "#d6246e");
    b.text("You're invited to", 0.5, 0.24, 0.8, 0.06, { font: "Caveat", weight: 700, color: "#7a1546" });
    b.text("Aarav's\n5th birthday", 0.5, 0.42, 0.9, 0.125, { font: "Pacifico", weight: 400, color: "#d6246e", lineHeight: 1.3 });
    b.shape("rect", 0.5, 0.7, 0.72, 0.24, solid("#ffffff"), {}, { radius: 36 });
    b.text("Saturday 14 March, 5 pm\nSunshine Hall, Pune", 0.5, 0.68, 0.66, 0.05, { font: "Baloo 2", weight: 800, color: "#3a2a10", lineHeight: 1.35 });
    b.text("RSVP 98765 43210", 0.5, 0.77, 0.6, 0.036, { font: "Baloo 2", weight: 500, color: "#7a6a4a" });
    return b.d;
  } },
  { id: "wedding", name: "Save the date", categories: ["Wedding Videos"], tags: "wedding shaadi invitation save the date marriage", kind: "video", w: 1080, h: 1920, at: 4, build() {
    const b = board("video", 1080, 1920, grad("#5a1030", "#2b0617", 180));
    b.shape("rect", 0.5, 0.5, 0.9, 0.944, { type: "none" }, { ...enter("fade", 0, 8, 1.2) }, { stroke: "#d9ab5b", strokeWidth: 3 });
    b.shape("rect", 0.5, 0.5, 0.87, 0.927, { type: "none" }, { ...enter("fade", 0.2, 8, 1.2) }, { stroke: "#d9ab5b", strokeWidth: 1.5 });
    b.photo(0.5, 0.32, 0.6, 0.3375, "#b9576f", "#5e1d38", { ...enter("fade", 0.4, 8, 1) }, { kind: "ellipse", stroke: "#d9ab5b", strokeWidth: 8 });
    b.text("Together with their families", 0.5, 0.532, 0.8, 0.036, { font: "Lora", weight: 400, color: "#e9c98f" }, enter("fade", 1, 8, 0.8));
    b.text("Priya\n&\nRohan", 0.5, 0.69, 0.8, 0.135, { font: "Playfair Display", weight: 400, italic: true, color: "#fff1d6", lineHeight: 1 }, enter("blur", 1.5, 8, 1));
    b.text("12 December 2026", 0.5, 0.845, 0.8, 0.055, { font: "Playfair Display", weight: 700, color: "#e9c98f", spacing: 40 }, enter("rise", 2.6, 8, 0.8));
    b.text("The Lake Palace, Udaipur", 0.5, 0.89, 0.8, 0.036, { font: "Lora", weight: 400, color: "#f3dfc6" }, enter("rise", 3, 8, 0.8));
    return b.d;
  } },
  { id: "travel", name: "Travel diary", categories: ["Travel Videos", "Instagram Reels"], tags: "travel vlog trip holiday", kind: "video", w: 1080, h: 1920, at: 1.8, build() {
    const b = board("video", 1080, 1920, solid("#0e2a35"));
    const looks = [["#f3b562", "#d1495b"], ["#74c7b8", "#1b4b5a"], ["#ffd9a0", "#3b7ea1"]];
    looks.forEach(([a, c], i) => b.photo(0.5, 0.5, 1, 1, a, c, { start: i * 2.5, duration: 2.5, keys: { scale: [{ t: 0, v: i % 2 ? 1.14 : 1, ease: "linear" }, { t: 2.5, v: i % 2 ? 1 : 1.14, ease: "linear" }] }, ...(i ? { transIn: { type: i === 1 ? "zoom" : "push", duration: 0.5 } } : {}) } as Opts));
    b.text("48 hours in", 0.5, 0.375, 0.9, 0.075, { font: "Caveat", weight: 700 }, { start: 0.2, duration: 2.2, anim: { in: "fade", out: "fade", duration: 0.4 } });
    b.text("GOA", 0.5, 0.52, 1, 0.42, { font: "Anton", weight: 400, spacing: 20 }, { start: 0.4, duration: 2, anim: { in: "rise", out: "fade", duration: 0.5 } });
    [["Day 1", "Old town and prawn thali"], ["Day 2", "Sunrise at the lighthouse"]].forEach(([h, t], i) => {
      b.text(h, 0.5, 0.79, 0.84, 0.05, { font: "Space Mono", weight: 700, align: "left" }, { start: 2.9 + i * 2.5, duration: 2, anim: { in: "typewriter", out: "none", duration: 0.4 } });
      b.text(t, 0.5, 0.86, 0.84, 0.085, { font: "DM Serif Display", weight: 400, align: "left", lineHeight: 1.05 }, { start: 3.1 + i * 2.5, duration: 1.8, anim: { in: "rise", out: "none", duration: 0.4 } });
    });
    return b.d;
  } },
  { id: "diwali", name: "Diwali greeting", categories: ["Festival Greetings"], tags: "diwali deepavali festival marathi hindi दिवाळी", kind: "photo", w: 1080, h: 1080, at: 0, build() {
    const b = board("photo", 1080, 1080, { type: "radial", angle: 0, from: "#7a1f6b", to: "#1d0a33" });
    b.shape("ellipse", 0.5, 0.36, 0.8, 0.8, { type: "radial", angle: 0, from: "#ffb224aa", to: "#ffb22400" });
    for (let i = 0; i < 12; i++) b.shape("diamond", 0.5 + Math.cos((i * Math.PI) / 6) * 0.25, 0.36 + Math.sin((i * Math.PI) / 6) * 0.25, 0.045, 0.1, solid(i % 2 ? "#ff7a2f" : "#ffcf5c"), { rotation: i * 30 + 90 });
    b.icon("flame", 0.5, 0.35, 0.26, "#ffcf5c", {}, 1.5);
    b.text("शुभ दीपावली", 0.5, 0.74, 0.92, 0.15, { font: "Yatra One", weight: 400, color: "#ffe3a1", gradient: "#ff9d2f" });
    b.text("आपणास व आपल्या परिवारास हार्दिक शुभेच्छा", 0.5, 0.86, 0.9, 0.042, { font: "Mukta", weight: 400, color: "#f5d9ef" });
    b.text("Your name or business", 0.5, 0.94, 0.8, 0.03, { weight: 600, color: "#ffcf5c" });
    return b.d;
  } },
  { id: "corporate", name: "Quarterly update", categories: ["Corporate Presentations"], tags: "business report company numbers presentation", kind: "video", w: 1920, h: 1080, at: 3, build() {
    const b = board("video", 1920, 1080, solid("#f5f6f3"));
    b.shape("rect", 0.17, 0.5, 0.34, 1, solid("#0f3d3e"), { duration: 6, transIn: { type: "slide-right", duration: 0.6 } });
    b.text("Quarterly\nupdate", 0.17, 0.42, 0.27, 0.105, { font: "Inter", align: "left", spacing: -20, lineHeight: 1.05 }, enter("rise", 0.5, 6));
    b.text("Your company, Q1 2026", 0.17, 0.9, 0.27, 0.028, { font: "Inter", weight: 400, color: "#a9cfca", align: "left" }, enter("fade", 0.8, 6));
    [["₹4.2 cr", "revenue"], ["1,840", "new customers"], ["96%", "on-time delivery"]].forEach(([n, l], i) => {
      b.text(n, 0.66, 0.24 + i * 0.26, 0.52, 0.14, { font: "Inter", color: "#0f3d3e", align: "left", spacing: -30 }, enter("rise", 1 + i * 0.4, 6));
      b.text(l, 0.66, 0.34 + i * 0.26, 0.52, 0.036, { font: "Inter", weight: 400, color: "#5b6b69", align: "left" }, enter("fade", 1.2 + i * 0.4, 6));
    });
    return b.d;
  } },
  { id: "poster", name: "Event poster", categories: ["Marketing Posters"], tags: "poster event music concert gig", kind: "photo", w: 1080, h: 1350, at: 0, build() {
    const b = board("photo", 1080, 1350, solid("#efe7da"));
    b.shape("ellipse", 0.5, 0.4, 0.84, 0.672, solid("#e2371f"));
    b.photo(0.5, 0.41, 0.52, 0.6, "#2a2a2a", "#0b0b0b", { blend: "multiply", adjust: { grain: 40 } });
    b.text("LIVE", 0.5, 0.4, 1.05, 0.5, { font: "Anton", weight: 400, color: "#efe7da", spacing: 10 }, { blend: "difference" });
    b.text("Open-air\nmusic night", 0.32, 0.835, 0.52, 0.066, { font: "Archivo Black", weight: 400, color: "#151515", align: "left", lineHeight: 1 });
    b.text("Fri 20 Feb\n7 pm onwards\nRiverside grounds", 0.79, 0.835, 0.38, 0.032, { font: "Space Mono", weight: 700, color: "#151515", align: "left", lineHeight: 1.4 });
    b.text("Free entry", 0.5, 0.955, 0.88, 0.032, { font: "Space Mono", weight: 400, color: "#e2371f", align: "left" });
    return b.d;
  } },
  { id: "fb-hiring", name: "We're hiring", categories: ["Facebook Posts", "Business Advertisements"], tags: "job hiring recruitment vacancy", kind: "photo", w: 1200, h: 630, at: 0, build() {
    const b = board("photo", 1200, 630, solid("#12324f"));
    b.shape("ellipse", 0.88, 0.2, 0.6, 1.14, solid("#1b4a73"));
    b.photo(0.79, 0.55, 0.32, 0.72, "#8fc4e8", "#2d6d9e", {}, { radius: 24 });
    b.text("We're hiring", 0.31, 0.33, 0.54, 0.15, { align: "left", spacing: -20 });
    b.text("Kitchen staff, delivery riders and a store manager", 0.29, 0.53, 0.5, 0.062, { weight: 400, color: "#cfe3f3", align: "left", lineHeight: 1.35 });
    b.text("Apply at yourwebsite.com", 0.27, 0.8, 0.46, 0.052, { weight: 600, color: "#12324f", bg: "#ffd166", bgPad: 22, bgRadius: 40, align: "left" });
    return b.d;
  } },
];
