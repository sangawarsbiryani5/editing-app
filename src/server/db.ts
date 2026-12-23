import pg from "pg";

pg.types.setTypeParser(20, Number); // bigint columns hold byte counts, well under 2^53

const g = globalThis as unknown as { __pool?: pg.Pool };

export function pool() {
  g.__pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_SIZE) || 10 });
  return g.__pool;
}

export async function q<T extends pg.QueryResultRow = any>(sql: string, args: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(sql, args)).rows;
}

export async function one<T extends pg.QueryResultRow = any>(sql: string, args: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, args))[0] ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("begin");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
