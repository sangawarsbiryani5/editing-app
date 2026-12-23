import { z } from "zod";
import { docSchema } from "@/engine/schema";
import { q, tx } from "@/server/db";
import { authed, body, HttpError, json } from "@/server/http";
import { getProject } from "@/server/projects";
import { storage } from "@/server/storage";

export const GET = authed(async ({ params, user }) => {
  const p = await getProject(params.id, user.id);
  return json({ id: p.id, name: p.name, doc: p.doc, revision: p.revision, updatedAt: p.updated_at });
});

/** Autosave. Fails with 409 when another tab or device saved in between. */
export const PUT = authed(async ({ req, params, user }) => {
  const f = await body(req, z.object({ doc: docSchema, revision: z.number().int() }));
  const revision = await tx(async (c) => {
    const p = (await c.query("select revision, doc from projects where id = $1 and user_id = $2 and deleted_at is null for update", [params.id, user.id])).rows[0];
    if (!p) throw new HttpError(404, "Project not found");
    if (p.revision !== f.revision) throw new HttpError(409, "This project was changed in another tab or device", { revision: p.revision });
    // Keeps a restore point at most every ten minutes, and the latest 30 of them.
    const recent = await c.query("select 1 from project_versions where project_id = $1 and created_at > now() - interval '10 minutes'", [params.id]);
    if (!recent.rowCount) {
      await c.query("insert into project_versions (project_id, revision, doc) values ($1,$2,$3)", [params.id, p.revision, p.doc]);
      await c.query("delete from project_versions where project_id = $1 and revision not in (select revision from project_versions where project_id = $1 order by revision desc limit 30)", [params.id]);
    }
    await c.query("update projects set doc = $2, width = $3, height = $4, revision = revision + 1, updated_at = now() where id = $1", [params.id, f.doc, f.doc.width, f.doc.height]);
    return p.revision + 1;
  });
  return json({ revision });
});

export const PATCH = authed(async ({ req, params, user }) => {
  const f = await body(req, z.object({ name: z.string().trim().min(1).max(120).optional(), trashed: z.boolean().optional() }));
  await getProject(params.id, user.id);
  if (f.name) await q("update projects set name = $2, updated_at = now() where id = $1", [params.id, f.name]);
  if (f.trashed !== undefined) await q("update projects set deleted_at = case when $2 then now() end where id = $1", [params.id, f.trashed]);
  return json({ ok: true });
});

/** Permanent. Only projects already in the trash can be removed. */
export const DELETE = authed(async ({ params, user }) => {
  const p = await getProject(params.id, user.id);
  if (!p.deleted_at) throw new HttpError(409, "Move the project to the trash first");
  await q("delete from projects where id = $1", [p.id]);
  if (p.thumbnail_key) await storage().remove(p.thumbnail_key);
  return json({ ok: true });
});
