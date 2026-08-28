import type { CraveMcpConfig } from '../helpers/config.js';
import { assertSafeApiPath } from '../helpers/api-path.js';

export class CraveApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Thin fetch wrapper for public storefront and private merchant APIs. */
export class CraveClient {
  constructor(private readonly config: CraveMcpConfig) {}

  resolveLocationId(locationId?: string): string {
    const resolved = locationId || this.config.defaultLocationId;
    if (!resolved) {
      throw new Error(
        'No locationId provided and CRAVEUP_LOCATION_ID is not set. Pass locationId explicitly.',
      );
    }
    return resolved;
  }

  async request<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      headers?: Record<string, string>;
      auth?: 'private' | 'public';
    } = {},
  ): Promise<T> {
    assertSafeApiPath(path);
    const auth = options.auth ?? 'private';
    if (auth === 'private' && !this.config.apiKey) {
      throw new Error(
        'CRAVEUP_API_KEY is not set. Configure a private MCP/CLI integration key for management operations.',
      );
    }
    const headers: Record<string, string> = { ...options.headers };
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === 'x-api-key') delete headers[name];
    }
    if (auth === 'private') headers['X-API-Key'] = this.config.apiKey!;
    let body: string | FormData | undefined;

    if (options.formData) {
      // fetch sets the multipart boundary header itself.
      body = options.formData;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    const method = options.method ?? (body ? 'POST' : 'GET');
    const response = await fetch(`${this.config.baseUrl}${path}`, {
      method,
      headers,
      body,
      redirect: 'error',
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new CraveApiError(
        response.status,
        typeof payload.message === 'string'
          ? payload.message
          : `Crave API error (HTTP ${response.status})`,
        typeof payload.code === 'string' ? payload.code : undefined,
      );
    }
    if (method === 'GET') {
      return payload as T;
    }
    return {
      environment: this.config.environment,
      ...payload,
    } as T;
  }
}
