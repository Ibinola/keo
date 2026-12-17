'use client';

// Same-origin JSON calls to Keo's own API. Every state-changing call carries the JSON content type
// and the x-keo-request header the server requires (CSRF defence). Cookies are HttpOnly: this code
// never sees a session token.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const method = init.method ?? 'GET';
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers:
        method === 'GET'
          ? { accept: 'application/json' }
          : { 'content-type': 'application/json', 'x-keo-request': '1' },
      body: method === 'GET' ? undefined : JSON.stringify(init.body ?? {}),
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'You appear to be offline. Check your connection and try again.',
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  if (!res.ok)
    throw new ApiError(
      res.status,
      data.error?.code ?? 'INTERNAL',
      data.error?.message ?? 'Something went wrong. Please try again.',
    );
  return data as T;
}
