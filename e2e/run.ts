/**
 * Drives the running app in Chrome: signs up, edits a video and a photo, exports, and checks the exported
 * files with ffprobe. Needs the app and the worker running, plus FFmpeg.
 * PART=video or PART=photo runs one half, so both can run side by side.
 *   APP_URL=http://localhost:3000 CHROME=/usr/bin/google-chrome npm run test:e2e
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import sharp from "sharp";

const URL_ = process.env.APP_URL ?? "http://localhost:3000", OUT = path.resolve("e2e/out"), M = path.join(OUT, "media");
mkdirSync(M, { recursive: true });
const ff = (...a: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const media = (f: string, ...a: string[]) => { const p = path.join(M, f); if (!existsSync(p)) ff(...a, p); return p; };

// Left half red, right half blue for the first 3 s, then green. Makes frame positions easy to check.
const clip = media("clip.mp4", "-f", "lavfi", "-i", "color=red:s=1280x720:r=30:d=3[a];color=blue:s=640x720:r=30:d=3[b];[a][b]overlay=640:0[l];color=green:s=1280x720:r=30:d=3[g];[l][g]concat=n=2", "-f", "lavfi", "-i", "sine=f=440:r=48000:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac");
const hevc = media("phone.mov", "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=25:d=2", "-f", "lavfi", "-i", "sine=f=880:r=44100:d=2", "-c:v", "libx265", "-x265-params", "log-level=error", "-pix_fmt", "yuv420p10le", "-c:a", "aac");
const music = media("music.mp3", "-f", "lavfi", "-i", "sine=f=220:r=44100:d=10");
const photo = media("photo.jpg", "-f", "lavfi", "-i", "gradients=s=2000x1400:c0=0xf5c08a:c1=0x3a6ea5:x0=0:y0=0:x1=2000:y1=1400", "-frames:v", "1");
const evil = path.join(M, "playlist.mp4");
writeFileSync(evil, "#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n");

let passed = 0;
const failed: string[] = [];
function check(name: string, ok: unknown, detail: unknown = "") {
  if (ok) passed++, console.log("  ok  ", name);
  else failed.push(name), console.log("  FAIL", name, detail);
}
const probe = (f: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-count_frames", "-of", "json", f]).toString());
const pixel = async (f: string, x: number, y: number) => [...(await sharp(f).extract({ left: x, top: y, width: 4, height: 4 }).resize(1, 1).removeAlpha().raw().toBuffer())];
const frameAt = (f: string, t: number) => { const p = path.join(OUT, `frame-${t}.png`); ff("-ss", String(t), "-i", f, "-frames:v", "1", p); return p; };
const near = (a: number[], b: number[], tol = 45) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
page.setDefaultTimeout(20000);
const shot = (n: string, p: Page = page) => p.screenshot({ path: path.join(OUT, `${n}.png`) });
const btn = (name: string | RegExp, p: Page = page) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const get = async (p: string) => (await ctx.request.get(`${URL_}/api/${p}`)).json();
const pid = () => page.url().split("/").pop()!;
const saved = () => page.waitForSelector('[data-testid=save-state][data-state=saved]');
const doc = async () => (await saved(), (await get(`projects/${pid()}`)).doc);
const clips = (d: any, type?: string) => d.tracks.flatMap((t: any) => t.clips).filter((c: any) => !type || c.type === type);
const time = () => page.getByTestId("timecode").innerText();
async function exportAs(format: string, name: string, size?: string) {
  await btn("Export").click();
  const again = page.getByRole("button", { name: "Export again" });
  if (await again.isVisible().catch(() => false)) await again.click();
  const d = page.locator("dialog");
  await d.getByRole("button", { name: format, exact: true }).click();
  if (size) await d.getByRole("radio", { name: size, exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), d.getByRole("button", { name: "Export", exact: true }).click()]);
  const f = path.join(OUT, name);
  await dl.saveAs(f);
  await page.getByText("A copy is in your export history.").waitFor();
  await d.getByRole("button", { name: "Close" }).click();
  return f;
}

async function step(name: string, fn: () => Promise<void>) {
  const part = /^(Video|Export|Clip|Crash)/.test(name) ? "video" : /^(Photo|Templates)/.test(name) ? "photo" : null;
  if (part && process.env.PART && process.env.PART !== part) return;
  console.log(name);
  try { await fn(); } catch (e: any) { failed.push(`${name}: ${e.message.split("\n").slice(0, 4).join(" ")}`); console.log("  FAIL", e.message.split("\n").slice(0, 6).join("\n       ")); await shot(`fail-${name.replace(/\W+/g, "-")}`).catch(() => {}); }
}

const email = `t${Date.now()}${process.pid}@example.com`;
await step("Account", async () => {
  await page.goto(URL_);
  check("signed-out visitors land on sign-in", page.url().includes("/login"));
  check("Google is disabled until configured", await page.getByText("Google sign-in is not set up yet").isVisible());
  await shot("login");
  await page.goto(`${URL_}/signup`);
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse");
  await btn("Create account").click();
  await page.getByText("What are you making?").waitFor();
  check("account created and signed in", true);
});

await step("Video: upload and arrange", async () => {
  await btn(/^Video editor/).click();
  await btn(/YouTube Video/).click();
  await page.waitForURL(/\/edit\//);
  await page.getByRole("heading", { name: "Media" }).waitFor();
  await page.locator('aside input[type=file]').first().setInputFiles([clip, hevc]);
  await page.locator("[data-clip]").nth(1).waitFor({ timeout: 60000 });
  let d = await doc();
  check("both files are on the timeline, one after the other", clips(d, "video").length === 2 && Math.abs(clips(d)[1].start - clips(d)[0].duration) < 0.05, clips(d).map((c: any) => [c.name, c.start, c.duration]));
  const a = (await get("assets")).assets;
  check("10-bit HEVC phone video got a web-ready copy", a.find((x: any) => x.name === "phone.mov").variants.includes("master"));
  await page.locator('aside input[type=file]').first().setInputFiles([evil]);
  await page.waitForFunction(() => document.body.innerText.includes("Could not read"), null, { timeout: 60000 });
  check("a playlist dressed up as MP4 is refused", true);
});

await step("Video: cut, undo, play", async () => {
  await page.keyboard.press("Home");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
  check("moving by seconds", (await time()) === "00:02:00", await time());
  await page.keyboard.press("ArrowRight");
  check("moving by one frame", (await time()) === "00:02:01", await time());
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await page.keyboard.press("s");
  check("S splits at the playhead", clips(await doc()).length === 3);
  await page.keyboard.press("Control+z");
  check("undo", clips(await doc()).length === 2);
  await page.keyboard.press("Control+Shift+Z");
  let d = await doc();
  check("redo", clips(d).length === 3);
  const mid = clips(d).sort((a: any, b: any) => a.start - b.start)[1];
  check("second piece continues at 2 s of the file", Math.abs(mid.in - 2) < 0.01, mid.in);
  await page.keyboard.press("Home");
  await page.keyboard.press("Space");
  await page.waitForTimeout(1500);
  await page.keyboard.press("Space");
  const t = await time();
  check("space plays and pauses in real time", /^00:0[1-2]:/.test(t), t);
  await page.waitForTimeout(300);
  check("stays paused", (await time()) === t);
  const px = await page.evaluate(() => { const c = document.querySelector("canvas[aria-label=Preview]") as HTMLCanvasElement, x = c.getContext("2d")!; return [0.25, 0.75].map((k) => [...x.getImageData(c.width * k, c.height / 2, 1, 1).data.slice(0, 3)]); });
  check("the preview shows the video", near(px[0], [254, 0, 0], 60) && near(px[1], [0, 0, 254], 60), px);
});

await step("Video: titles, music, transition, filter", async () => {
  await page.keyboard.press("Home");
  await btn("Text").click();
  await btn("Heading").click();
  await page.getByLabel("Text content").fill("नमस्ते World");
  await btn("Audio").click();
  await page.locator('aside input[type=file]').first().setInputFiles([music]);
  await btn("Add music.mp3 to the timeline").click({ timeout: 60000 });
  await page.getByRole("tab", { name: "Audio" }).waitFor();
  await page.locator("[data-clip]", { hasText: "clip.mp4" }).nth(1).click();
  await btn("Transitions").click();
  await btn("Cross dissolve").click();
  await page.waitForTimeout(400);
  await page.keyboard.press("Space");
  const d = await doc(), all = clips(d);
  check("title with Devanagari text", all.some((c: any) => c.text?.text === "नमस्ते World"));
  check("music on its own audio track", d.tracks.some((t: any) => t.kind === "audio" && t.clips.length === 1));
  check("transition saved on the clip", all.some((c: any) => c.transIn?.type === "dissolve"), all.map((c: any) => c.transIn));
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(500);
  await shot("video-editor");
});

await step("Video: drag on the timeline", async () => {
  const title = page.locator("[data-clip]", { hasText: "नमस्ते" }), b = (await title.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  let t = clips(await doc(), "text")[0];
  check("dragging moves a clip", t.start > 0.1, t.start);
  const e = (await title.boundingBox())!, was = t.duration;
  await page.mouse.move(e.x + e.width - 3, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(e.x + e.width - 60, e.y + e.height / 2, { steps: 5 });
  await page.mouse.up();
  t = clips(await doc(), "text")[0];
  check("dragging the edge trims it", t.duration < was - 0.2, [was, t.duration]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  t = clips(await doc(), "text")[0];
  check("each drag is one undo step", t.start === 0 && t.duration === was, [t.start, t.duration]);
});

let mp4 = "";
await step("Export: MP4", async () => {
  mp4 = await exportAs("MP4", "out.mp4", "720p");
  const p = probe(mp4), v = p.streams.find((s: any) => s.codec_type === "video"), a = p.streams.find((s: any) => s.codec_type === "audio");
  check("H.264 at 1280 × 720", v.codec_name === "h264" && v.width === 1280 && v.height === 720, [v.codec_name, v.width, v.height]);
  check("AAC sound", a?.codec_name === "aac", a?.codec_name);
  const want = Math.round(Math.max(...clips(await doc()).map((c: any) => c.start + c.duration)) * 30);
  check("every frame is there", Math.abs(+v.nb_read_frames - want) <= 1, [v.nb_read_frames, want]);
  check("sound and picture end together", Math.abs(+v.duration - +a.duration) < 0.08, [v.duration, a.duration]);
  check("frame at 1 s: red left, blue right", near(await pixel(frameAt(mp4, 1), 60, 60), [254, 0, 0]) && near(await pixel(frameAt(mp4, 1), 1200, 60), [0, 0, 254]));
  check("frame at 4 s: green", near(await pixel(frameAt(mp4, 4), 60, 60), [0, 128, 0]));
});

await step("Export: other formats", async () => {
  const webm = probe(await exportAs("WEBM", "out.webm", "480p"));
  check("WebM", webm.streams.some((s: any) => s.codec_name === "vp9") && webm.streams.some((s: any) => s.codec_name === "opus"));
  const mov = probe(await exportAs("MOV", "out.mov", "480p"));
  check("MOV", mov.format.format_name.includes("mov") && mov.streams.length === 2);
  const gif = probe(await exportAs("GIF", "out.gif"));
  check("GIF", gif.streams[0].codec_name === "gif" && +gif.streams[0].nb_read_frames > 50, gif.streams[0].nb_read_frames);
  check("MP3", probe(await exportAs("MP3", "out.mp3")).streams[0].codec_name === "mp3");
  const wav = await exportAs("WAV", "out.wav"), w = probe(wav);
  check("WAV", w.streams[0].codec_name === "pcm_s16le");
  const vol = execFileSync("bash", ["-c", `ffmpeg -hide_banner -i "${wav}" -af volumedetect -f null - 2>&1 | grep max_volume`]).toString();
  check("the mix is audible and not clipped", /max_volume: -(?!91)\d/.test(vol), vol.trim());
});

await step("Export: cancel", async () => {
  await btn("Export").click();
  await page.getByRole("button", { name: "Export again" }).click();
  const d = page.locator("dialog");
  await d.getByRole("button", { name: "MP4", exact: true }).click();
  await d.getByRole("radio", { name: "4K" }).click();
  await d.getByRole("button", { name: "Export", exact: true }).click();
  await btn("Cancel export").click();
  await d.getByText("Format").waitFor();
  await d.getByRole("button", { name: "Close" }).click();
  await page.waitForTimeout(300);
  const l = (await get("exports")).exports;
  check("cancelled export is recorded as cancelled", l[0].status === "cancelled", l[0]);
  check("finished exports can be downloaded again", l.filter((e: any) => e.status === "done" && e.assetId).length === 6, l.length);
});

await step("Clip tools on the server", async () => {
  await page.locator("[data-clip]", { hasText: "phone.mov" }).click();
  await page.getByRole("tab", { name: "Speed" }).click();
  await btn("2×").click();
  await btn("Reverse").click();
  await page.getByText("Done. The original file").waitFor({ timeout: 60000 });
  const c = clips(await doc(), "video").sort((a: any, b: any) => b.start - a.start)[0], a = (await get(`assets/${c.assetId}`));
  check("reversed copy replaces the clip's file", /reversed/.test(a.name) && Math.abs(a.duration - 2) < 0.15, [a.name, a.duration]);
  check("double speed halves the clip", Math.abs(c.duration - 1) < 0.05, c.duration);
});

await step("Crash recovery", async () => {
  let down = true;
  await ctx.route("**/api/projects/*", (r) => (down && r.request().method() === "PUT" ? r.abort() : r.continue()));
  await page.keyboard.press("Home");
  await btn("Elements").click();
  await btn("Add star").click();
  await page.waitForSelector("[data-testid=save-state][data-state=offline]");
  check("shows that it is offline", true);
  const url = page.url(), cdp = await ctx.newCDPSession(page), crashed = page.waitForEvent("crash");
  cdp.send("Page.crash").catch(() => {}); // a real crash: the tab gets no chance to save on its way out
  await crashed;
  const p2 = await ctx.newPage();
  down = false;
  await p2.goto(url);
  await p2.getByText("Recovered changes from your last session").waitFor();
  await p2.waitForSelector('[data-testid=save-state][data-state=saved]');
  const d = (await get(`projects/${url.split("/").pop()}`)).doc;
  check("work done while offline comes back", clips(d, "shape").length === 1);
  // An older draft than the server's copy must ask first, and never replace newer work by itself.
  await p2.evaluate(([id, doc]) => new Promise((res) => {
    const o = indexedDB.open("studio", 1);
    o.onsuccess = () => { const t = o.result.transaction("drafts", "readwrite"); t.objectStore("drafts").put({ revision: 0, doc }, id); t.oncomplete = () => res(0); };
  }), [url.split("/").pop(), { ...d, background: { type: "solid", color: "#123456" } }] as const);
  await p2.reload();
  await p2.getByText("Unsaved changes found").waitFor();
  const after = (await get(`projects/${url.split("/").pop()}`)).doc;
  check("an older draft asks before replacing anything", after.background.color !== "#123456");
  await p2.close();
});

const page2 = await ctx.newPage();
page2.on("pageerror", (e) => errors.push(e.message));
page2.setDefaultTimeout(20000);
await step("Photo editor", async () => {
  const p = page2, b = (n: string | RegExp) => btn(n, p), state = async () => { await p.waitForSelector('[data-testid=save-state][data-state=saved]'); return (await get(`projects/${p.url().split("/").pop()}`)).doc; };
  await p.goto(URL_);
  await b(/^Photo editor/).click();
  await p.locator("dialog input[type=file]").setInputFiles(photo);
  await p.waitForURL(/\/edit\//, { timeout: 60000 });
  await p.getByRole("heading", { name: "Layers" }).waitFor();
  let d = await state();
  check("canvas takes the size of the photo", d.width === 2000 && d.height === 1400, [d.width, d.height]);
  await p.locator("aside button", { hasText: "photo.jpg" }).first().click();
  await p.getByRole("tab", { name: "Colour" }).click();
  await p.getByLabel("Exposure value").fill("40");
  await p.keyboard.press("Enter");
  await b("Filters").click();
  await b("Noir").click();
  d = await state();
  check("adjustment and filter saved", clips(d)[0].adjust.exposure === 40 && clips(d)[0].filter.id === "noir");
  await p.waitForTimeout(400);
  const grey = await p.evaluate(() => { const c = document.querySelector("canvas[aria-label=Preview]") as HTMLCanvasElement; return [...c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3)]; });
  check("the filter shows in the preview", Math.max(...grey) - Math.min(...grey) < 6, grey);
  await shot("photo-editor", p);
  await b("Draw").click();
  await b("Brush").click();
  const box = (await p.locator("canvas[aria-label=Preview]").boundingBox())!;
  await p.mouse.move(box.x + 100, box.y + 100);
  await p.mouse.down();
  await p.mouse.move(box.x + 300, box.y + 200, { steps: 12 });
  await p.mouse.up();
  d = await state();
  check("brush makes a drawing layer", clips(d, "draw")[0]?.strokes[0].pts.length > 10);
  await p.keyboard.press("Escape");
  await b("Layers").click();
  await p.locator("aside button", { hasText: "photo.jpg" }).first().click();
  await p.getByRole("tab", { name: "Layout" }).click();
  await b("Crop").click();
  await b("1:1").click();
  await shot("photo-crop", p);
  await b("Apply crop").click();
  d = await state();
  check("square crop trims the canvas too", Math.abs(d.width - 1400) < 2 && Math.abs(d.height - 1400) < 2, [d.width, d.height]);
  await b("Export").click();
  const [dl] = await Promise.all([p.waitForEvent("download"), p.locator("dialog").getByRole("button", { name: "Export", exact: true }).click()]);
  const f = path.join(OUT, "photo.png");
  await dl.saveAs(f);
  const m = await sharp(f).metadata();
  check("PNG has the cropped size", m.width === d.width && m.height === d.height && m.format === "png", [m.width, m.height]);
});

await step("Templates, dashboard, privacy", async () => {
  const p = page2;
  await p.goto(`${URL_}/templates`);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(OUT, "templates.png"), fullPage: true });
  await p.getByLabel("Search templates").fill("biryani");
  await p.getByRole("button", { name: /Today's special/ }).click();
  await btn("Use template", p).click();
  await p.waitForURL(/\/edit\//);
  await p.waitForTimeout(1500);
  await shot("template-in-editor", p);
  const tid = p.url().split("/").pop()!;
  await p.waitForTimeout(500);
  await btn("Back to projects", p).click();
  await p.waitForURL(/\/projects/);
  await p.waitForTimeout(800);
  await shot("projects", p);
  await btn("More for Today's special", p).click();
  await btn("Move to trash", p).click();
  await p.getByText("Moved to trash").waitFor();
  await p.goto(`${URL_}/trash`);
  check("deleted project is in the trash", await p.getByText("Today's special").first().waitFor().then(() => true));
  await btn("Restore Today's special", p).click();
  await p.goto(`${URL_}/`);
  await p.waitForTimeout(2500);
  await shot("home", p);
  const other = await browser.newContext(), r = other.request, H = { Origin: URL_ };
  check("signed-out API calls are refused", (await r.get(`${URL_}/api/projects/${tid}`)).status() === 401);
  await r.post(`${URL_}/api/auth/signup`, { headers: H, data: { name: "Other", email: `o${Date.now()}@example.com`, password: "another pass" } });
  const asset = (await get("assets")).assets[0].id;
  check("another account cannot open the project", (await r.get(`${URL_}/api/projects/${tid}`)).status() === 404);
  check("another account cannot read the file", (await r.get(`${URL_}/api/assets/${asset}/file`)).status() === 404);
  check("a tampered file link is refused", (await r.get(`${URL_}/api/storage/x/y/original.mp4?exp=9999999999&sig=abc`)).status() === 403);
  check("requests from other sites are refused", (await ctx.request.post(`${URL_}/api/auth/logout`, { headers: { Origin: "https://evil.example" } })).status() === 403);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${URL_}/`);
  await p.waitForTimeout(1200);
  await shot("mobile-home", p);
  await p.goto(`${URL_}/edit/${tid}`);
  await p.waitForTimeout(2000);
  await shot("mobile-editor", p);
  check("no sideways scrolling on a phone", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

check("no errors in the browser console", !errors.length, [...new Set(errors)].slice(0, 5));
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed`);
if (failed.length) console.log(failed.map((f) => `- ${f}`).join("\n")), process.exit(1);
