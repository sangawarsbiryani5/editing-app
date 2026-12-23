import { one } from "@/server/db";

export async function GET() {
  try {
    const r = await one("select count(*) filter (where status='queued')::int as queued, count(*) filter (where status='failed')::int as failed from jobs");
    return Response.json({ ok: true, jobs: r });
  } catch {
    return Response.json({ ok: false, error: "database unreachable" }, { status: 503 });
  }
}
