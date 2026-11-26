export async function send<T>(
  request: typeof fetch,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown },
): Promise<T> {
  const response = await request(url, {
    method: init.method ?? "POST",
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error ?? `Rainman request failed (${response.status}).`);
  }
  return payload;
}
