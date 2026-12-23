# Architecture

```
Browser                                Server                     Background
 editor (React, zustand)  -- save -->  Next.js API  <-- jobs -->  worker (FFmpeg)
 engine: preview + export              PostgreSQL                 proxy, poster, waveform,
 uploads in parts  ----------------->  disk or S3/R2  <---------  reverse, stabilise, denoise
```

## Decisions

**One document, one engine.** A project is one JSON document (`src/engine/schema.ts`). A photo is a document whose tracks hold one clip each. The same `Compositor` draws the preview, thumbnails, template cards and exports, so an export matches the preview.

**Exports run in the browser tab.** `src/engine/export.ts` draws every frame and encodes it with WebCodecs. This costs no server time and needs no second renderer. The limits: the tab must stay open, and speed depends on the person's computer.

**Edit with small copies, export from originals.** The worker makes a 720p copy for editing. The original is uploaded once and read again only at export. Formats that browsers cannot decode also get a full-quality web copy.

**The queue is a PostgreSQL table.** Workers take jobs with `for update skip locked`, retry with growing pauses, and send a heartbeat.

**Nothing gets lost.** Each change goes to IndexedDB at once and to the server about a second later. Saves carry a revision number, so two tabs cannot silently overwrite each other. After a crash the newer local copy returns by itself; if the server copy has moved on, the person chooses.

## Where things are

| Folder | Contents |
| --- | --- |
| `src/engine` | Document format, timeline operations, rendering, audio, playback, export. No React. |
| `src/editor` | Editor screens and state. |
| `src/app`, `src/components` | Pages, API routes, shared UI. |
| `src/server` | Accounts, storage drivers, projects, files, rate limits. |
| `worker` | Media jobs. |
| `migrations` | Database schema, applied in order by `npm run migrate`. |

To add a transition, filter or template: extend the list in `schema.ts`, `adjust.ts` or `src/lib/templates.ts`. The panels read those lists.

## Security

Passwords use scrypt. Session and reset tokens are stored only as hashes. Every project and file query includes the owner. Media links are signed and expire. Uploads are identified by their contents, and FFmpeg may only open local files in a fixed list of formats. Sign-in, codes and uploads are rate limited in PostgreSQL.

## Phase plan

| Phase | Contents | State |
| --- | --- | --- |
| 1 | Accounts, dashboard, photo and video editors, timeline, text, audio, transitions, export | Built |
| 2 | Filters, keyframes, templates and cloud storage | Built |
| 2 | Background rendering on the server, version history screen, motion tracking | To do |
| 3 | AI tools and the assistant | To do |
| 4 | Plans, payments, admin dashboard, analytics | To do |

**Background rendering.** The engine needs only a canvas, WebGL and WebCodecs, so a `render` job can run it in headless Chrome inside the worker and store the result as an export.

**AI tools.** Each capability (transcribe, remove background, generate image, speech) becomes an interface under `src/server/ai` with one adapter per provider, chosen by environment variables. Calls run as jobs and produce ordinary files or clips. A tool stays disabled until its provider is configured.

**AI assistant.** The model receives a summary of the document and may call only the functions in `src/engine/ops.ts`. Each request becomes one undo step.

**Payments.** `users.plan` exists and nothing changes it yet. Razorpay and Stripe will each have a checkout route and a signature-checked webhook, and only webhooks may change the plan. Limits then replace `STORAGE_QUOTA_GB` with values for each plan.

**Admin.** `users.role` exists. The admin pages will need `role = 'admin'` on the server for every request.
