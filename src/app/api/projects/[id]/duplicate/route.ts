import { nanoid } from "nanoid";
import { q } from "@/server/db";
import { authed, json } from "@/server/http";
import { getProject } from "@/server/projects";

export const POST = authed(async ({ params, user }) => {
  const p = await getProject(params.id, user.id), id = nanoid(16);
  await q("insert into projects (id,user_id,kind,name,width,height,doc) values ($1,$2,$3,$4,$5,$6,$7)", [id, user.id, p.kind, `${p.name} copy`.slice(0, 120), p.width, p.height, p.doc]);
  return json({ id });
});
