import type { ProjectSummary } from "@/lib/types";
import { one, q } from "./db";
import { HttpError } from "./http";
import { storage } from "./storage";

export async function listProjects(userId: string): Promise<ProjectSummary[]> {
  const rows = await q(
    "select id, kind, name, width, height, thumbnail_key, updated_at, deleted_at from projects where user_id = $1 order by updated_at desc limit 500",
    [userId],
  );
  return Promise.all(rows.map(async (r) => ({
    id: r.id, kind: r.kind, name: r.name, width: r.width, height: r.height,
    updatedAt: r.updated_at.toISOString(), deletedAt: r.deleted_at?.toISOString() ?? null,
    thumbnail: r.thumbnail_key ? await storage().signedUrl(r.thumbnail_key, { mime: "image/jpeg" }) : null,
  })));
}

export async function getProject(id: string, userId: string) {
  const p = await one("select * from projects where id = $1 and user_id = $2", [id, userId]);
  if (!p) throw new HttpError(404, "Project not found");
  return p;
}
