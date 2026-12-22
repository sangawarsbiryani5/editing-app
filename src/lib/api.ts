export class ApiError extends Error {
  constructor(public status: number, message: string, public data: any) {
    super(message);
  }
}

export async function api<T = any>(path: string, o: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, {
      method: o.method ?? (o.body ? "POST" : "GET"), keepalive: o.keepalive,
      ...(o.body ? { body: JSON.stringify(o.body), headers: { "Content-Type": "application/json" } } : {}),
    });
  } catch {
    throw new ApiError(0, "You are offline or the server cannot be reached", null);
  }
  const data = await r.json().catch(() => null);
  if (r.status === 401 && !path.startsWith("auth/") && !path.startsWith("me")) location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
  if (!r.ok) throw new ApiError(r.status, data?.error ?? "The server did not answer properly. Try again.", data);
  return data;
}
