import type { CraveMcpConfig } from '../helpers/config.js';

export class CraveApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Thin fetch wrapper for the Crave admin + storefront APIs, authenticated
 * with a merchant API key (X-API-Key). Location membership is enforced
 * server-side by the key.
 */
export class CraveClient {
  constructor(private readonly config: CraveMcpConfig) {}

  resolveLocationId(locationId?: string): string {
    const resolved = locationId || this.config.defaultLocationId;
    if (!resolved) {
      throw new Error('No locationId provided and CRAVEUP_LOCATION_ID is not set. Pass locationId explicitly.');
    }
    return resolved;
  }

  async request<T>(path: string, options: { method?: string; body?: unknown; formData?: FormData } = {}): Promise<T> {
    if (!this.config.apiKey) {
      throw new Error('CRAVEUP_API_KEY is not set. Run create_organization + connect_project, or set the env var.');
    }
    const headers: Record<string, string> = { 'X-API-Key': this.config.apiKey };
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
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new CraveApiError(
        response.status,
        typeof payload.message === 'string' ? payload.message : `Crave API error (HTTP ${response.status})`,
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
