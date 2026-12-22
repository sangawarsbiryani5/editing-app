import { nanoid } from "nanoid";
import { z } from "zod";
import { q } from "@/server/db";
import { authed, body, json } from "@/server/http";
import { getProject } from "@/server/projects";

export const GET = authed(async ({ user }) => {
  const rows = await q("select * from exports where user_id = $1 order by created_at desc limit 200", [user.id]);
  return json({
    exports: rows.map((e) => ({
      id: e.id, projectId: e.project_id, projectName: e.project_name, format: e.format, settings: e.settings,
      // A render lives in the browser tab. If that tab closed, nothing will ever finish the row.
      status: e.status === "rendering" && Date.now() - e.created_at > 6 * 3600_000 ? "failed" : e.status,
      error: e.error, assetId: e.asset_id, size: e.size, createdAt: e.created_at,
    })),
  });
});

const schema = z.object({ projectId: z.string(), format: z.string().max(10), settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])) });

export const POST = authed(async ({ req, user }) => {
  const f = await body(req, schema), p = await getProject(f.projectId, user.id), id = nanoid(16);
  await q("insert into exports (id,user_id,project_id,project_name,format,settings) values ($1,$2,$3,$4,$5,$6)", [id, user.id, p.id, p.name, f.format, f.settings]);
  return json({ id });
});
