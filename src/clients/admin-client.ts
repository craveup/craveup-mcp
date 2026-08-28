import { assertSafeApiPath } from '../helpers/api-path.js';

/** Admin API client — Clerk session bearer auth (from `craveup login`). */
export class CraveAdminError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class CraveAdminClient {
  constructor(
    private readonly baseUrl: string,
    private readonly accessToken: string,
  ) {}

  async request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
    assertSafeApiPath(path);
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: options.method ?? (options.body ? 'POST' : 'GET'),
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      redirect: 'error',
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new CraveAdminError(
        response.status,
        typeof payload.message === 'string' ? payload.message : `Admin API error (HTTP ${response.status})`,
        typeof payload.code === 'string' ? payload.code : undefined,
      );
    }
    return payload as T;
  }
}
