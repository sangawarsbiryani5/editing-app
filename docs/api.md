# HTTP API

JSON in and out, under `/api`. Sign-in sets an HTTP-only session cookie. Requests that change something are refused when their `Origin` is another site. Errors look like `{"error":"message"}` with a fitting status: 400 bad input, 401 signed out, 403 other site, 404 not found or not yours, 409 conflict, 413 too large or out of storage, 429 too many requests.

## Accounts

| Request | Body | Notes |
| --- | --- | --- |
| `POST /auth/signup` | `name, email, password` | Signs in. |
| `POST /auth/login` | `email, password` | |
| `POST /auth/logout` | | |
| `GET /auth/google` | | Goes to Google, returns to `/auth/google/callback`. |
| `POST /auth/phone` | `phone`, then `phone, code` | Sends a code, then checks it. |
| `POST /auth/reset` | `email`, or `token, password` | Sends a link, or sets the password. |
| `GET /me`, `PATCH /me` | | Profile, storage use, password. |

## Projects

| Request | Body | Notes |
| --- | --- | --- |
| `GET /projects` | | All projects, with those in the trash marked. |
| `POST /projects` | `name, doc` | |
| `GET /projects/:id` | | `doc` and `revision`. |
| `PUT /projects/:id` | `doc, revision` | Autosave. 409 when `revision` is out of date. |
| `PATCH /projects/:id` | | Rename, move to trash, restore. |
| `DELETE /projects/:id` | | Deletes for good. Only for projects already in the trash. |
| `POST /projects/:id/duplicate` | | |
| `PUT /projects/:id/thumbnail` | image bytes | |

`doc` is described by `docSchema` in `src/engine/schema.ts`. The server checks every save against it.

## Files

An upload has four steps, and can continue after a break from step 2:

1. `POST /assets` with `name, size` returns `id` and `partSize`.
2. `GET /assets/:id/parts` lists the parts that arrived.
3. For each missing part, `GET /assets/:id/parts/:n` returns the `url` to `PUT` the bytes to.
4. `POST /assets/:id/complete` checks the contents and queues the file for the worker.

| Request | Notes |
| --- | --- |
| `GET /assets` | The library. `status` goes from `processing` to `ready` or `failed`. |
| `GET`, `PATCH`, `DELETE /assets/:id` | Read, rename, delete. |
| `GET /assets/:id/file?v=proxy` | Redirects to a signed link. `v` names a prepared copy, such as `proxy`, `poster` or `peaks`. |
| `POST /assets/:id/derive` | `op`: `reverse`, `stabilize`, `denoise`, `enhance` or `audio`. Makes a new file in the background. |

## Exports, brand kit, health

| Request | Notes |
| --- | --- |
| `GET /exports`, `POST /exports` | History, and a new entry (`projectId, format, settings`). |
| `PATCH /exports/:id`, `DELETE /exports/:id` | Finish or remove an entry. |
| `GET /brand`, `PUT /brand` | Colours, fonts and logo. |
| `GET /health` | For uptime checks. |
