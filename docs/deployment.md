# Deployment

There are three parts: the **web app**, the **worker** (FFmpeg) and **PostgreSQL**. Media sits on a disk or in an S3-compatible bucket.

## One server with Docker

Good for a start: 2 CPU cores and 4 GB of memory at least, more if many people upload video.

1. Copy the repository to the server and create `.env` with `APP_SECRET`, `APP_URL=https://your-domain` and `POSTGRES_PASSWORD`.
2. Run `docker compose up -d --build`. Migrations run before the app starts.
3. Put a proxy with HTTPS in front of port 3000 and close that port to the outside. With Caddy: `your-domain { reverse_proxy localhost:3000 }`. HTTPS is required, because browsers only allow video encoding on secure pages.
4. Allow request bodies of at least 32 MB in the proxy when media is on the local disk. In nginx: `client_max_body_size 32m;`.
5. Back up the `pg` and `media` volumes.

Set `POSTGRES_PASSWORD` before the first start. PostgreSQL keeps the first one.

## Vercel, a bucket and a separate worker

Vercel runs the web app. It cannot run the worker, and it has no lasting disk, so `STORAGE_DRIVER=s3` is required.

1. Create a PostgreSQL database (Neon, Supabase, RDS) and use its pooled connection string.
2. Create a private bucket and add the CORS rule from [integrations](integrations.md#storage-s3-or-r2).
3. Import the repository in Vercel, add the [environment variables](environment.md), and deploy.
4. From your computer, run `DATABASE_URL=... npm run migrate`. Repeat it for each release that adds a file in `migrations/`.
5. Run the worker from the same `Dockerfile` on any container host (Railway, Render, Fly.io, ECS) with the command `node_modules/.bin/tsx worker/index.ts` and the same variables.

Uploads and downloads go straight between the browser and the bucket, so Vercel's request size limit does not affect them.

## Growing

- Start more workers. They share the queue safely, and a job whose worker dies is picked up again after two minutes.
- A worker needs free temporary disk space of about three times the largest upload.
- The web app keeps no state, so it can run in several copies when media is in a bucket.

## Watching it

- `GET /api/health` answers `{"ok":true,"jobs":{"queued":0,"failed":0}}`. A growing `queued` means more workers are needed.
- The worker logs each job with its time, or the reason it failed.
- Rate limits use the last address in `X-Forwarded-For`, which the proxy closest to the app adds. With two proxies in a row, make the inner one pass on the visitor's address.
