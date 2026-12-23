import { endSession } from "@/server/auth";
import { json, open } from "@/server/http";

export const POST = open(async () => {
  await endSession();
  return json({ ok: true });
});
