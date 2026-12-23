import { existsSync } from "node:fs";

/** Next.js reads .env by itself. The worker and the scripts call this. */
export function loadEnv() {
  for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);
}
