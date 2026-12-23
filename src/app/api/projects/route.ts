import { nanoid } from "nanoid";
import { z } from "zod";
import { docSchema } from "@/engine/schema";
import { q } from "@/server/db";
import { authed, body, json } from "@/server/http";
import { listProjects } from "@/server/projects";

export const GET = authed(async ({ user }) => json({ projects: await listProjects(user.id) }));

const schema = z.object({ name: z.string().trim().min(1).max(120), doc: docSchema });

export const POST = authed(async ({ req, user }) => {
  const { name, doc } = await body(req, schema), id = nanoid(16);
  await q("insert into projects (id,user_id,kind,name,width,height,doc) values ($1,$2,$3,$4,$5,$6,$7)", [id, user.id, doc.kind, name, doc.width, doc.height, doc]);
  return json({ id });
});
