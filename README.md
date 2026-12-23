# editing-app

A photo and video editing studio that runs in the browser. The app is called **Cutroom** for now; the name is one constant in `src/lib/brand.ts`.

## What works today

- **Accounts**: email and password. Google, phone and password-reset email switch on when their keys are set.
- **Video editor**: multi-track timeline, split, trim, drag, snap, undo and redo, speed, reverse, stabilise, crop, keyframes, 14 transitions, chroma key, captions with SRT import, voice recording, music, fades and noise removal.
- **Photo editor**: layers, crop, adjustments, curves, filters, LUTs, masks, healing, red-eye, drawing, text, shapes and stickers.
- **Export**: MP4, WebM, MOV, GIF, MP3, WAV, JPG, PNG (also transparent) and WebP, from 480p to 4K, with progress, cancel and retry.
- **Library**: projects, templates, uploads, brand kit, export history and trash.
- **Safety net**: autosave, recovery after a crash, and uploads that continue where they stopped.

Marked "coming soon" in the app: AI tools, automatic captions, background and object removal, stock media, plans and payments, and the admin dashboard. The plan is in [docs/architecture.md](docs/architecture.md).

## Try it online

[Open in GitHub Codespaces](https://codespaces.new/sangawarsbiryani5/editing-app). GitHub sets everything up, which takes several minutes the first time, and then opens the app. If no tab opens, use the **Ports** tab and open port 3000. This is for testing: only you can open the address, and it stops when idle. For a lasting site see [deployment](docs/deployment.md).

## Run it

With Docker, which also brings PostgreSQL and FFmpeg:

```bash
echo "APP_SECRET=$(openssl rand -hex 32)" > .env
docker compose up --build
```

Without Docker you need Node 22 or newer, PostgreSQL 14 or newer, and FFmpeg:

```bash
npm ci
cp .env.example .env      # set DATABASE_URL and APP_SECRET
npm run migrate
npm run dev               # the app, http://localhost:3000
npm run worker            # in a second terminal: prepares uploaded files
```

Uploads stay on "Preparing" until the worker runs. Use Chrome or Edge for exports; they have the widest video encoder support.

## Test it

```bash
npm run typecheck
npm test                  # timeline rules and rendering maths
npm run test:e2e          # needs Chrome, FFmpeg, and the app and worker running
```

The browser test creates its own accounts, so point it at a development database. `PART=video` or `PART=photo` runs one half.

## Documentation

- [Architecture and phase plan](docs/architecture.md)
- [Deployment](docs/deployment.md)
- [Environment variables](docs/environment.md)
- [HTTP API](docs/api.md)
- [Connecting Google, Twilio, Resend, S3 and R2](docs/integrations.md)
