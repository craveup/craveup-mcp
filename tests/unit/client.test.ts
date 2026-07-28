import { afterEach, describe, expect, it, vi } from 'vitest';
import { CraveApiError, CraveClient } from '../../src/clients/crave-client.js';
import type { CraveMcpConfig } from '../../src/helpers/config.js';

const config: CraveMcpConfig = {
  environment: 'sandbox',
  apiKey: 'crv_test_key',
  baseUrl: 'https://api.example.com',
  adminBaseUrl: 'https://admin.example.com',
  dashboardBaseUrl: 'https://sandbox.dashboard.craveup.com',
  oauthIssuer: 'https://refined-mosquito-31.clerk.accounts.dev',
  expectedApiKeyPrefix: 'crv_test_',
  defaultLocationId: 'loc-default',
};

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CraveClient.resolveLocationId', () => {
  it('prefers the explicit locationId', () => {
    expect(new CraveClient(config).resolveLocationId('loc-explicit')).toBe('loc-explicit');
  });

  it('falls back to the configured default', () => {
    expect(new CraveClient(config).resolveLocationId()).toBe('loc-default');
  });

  it('throws when neither is available', () => {
    const client = new CraveClient({ ...config, defaultLocationId: undefined });
    expect(() => client.resolveLocationId()).toThrow(/CRAVEUP_LOCATION_ID/);
  });
});

describe('CraveClient.request', () => {
  it('sends the API key and JSON body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { ok: true }));

    const client = new CraveClient(config);
    const result = await client.request('/api/v1/test', {
      method: 'POST',
      body: { a: 1 },
    });

    expect(result).toEqual({ environment: 'sandbox', ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/api/v1/test');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['X-API-Key']).toBe('crv_test_key');
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init?.body).toBe(JSON.stringify({ a: 1 }));
  });

  it('defaults to GET without a body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, {}));

    await new CraveClient(config).request('/api/v1/read');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
  });

  it('sends FormData without forcing a JSON content type', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, {}));

    const formData = new FormData();
    formData.append('name', 'Bowl');
    await new CraveClient(config).request('/api/v1/multipart', {
      method: 'PUT',
      formData,
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.body).toBe(formData);
    expect((init?.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('throws CraveApiError with the server message and code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(403, {
        success: false,
        message: 'No access to location',
        code: 'forbidden',
      }),
    );

    const error = await new CraveClient(config).request('/api/v1/denied').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CraveApiError);
    expect((error as CraveApiError).status).toBe(403);
    expect((error as CraveApiError).message).toBe('No access to location');
    expect((error as CraveApiError).code).toBe('forbidden');
  });

  it('degrades gracefully when the error body is not JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('gateway timeout', { status: 504 }));

    const error = await new CraveClient(config).request('/api/v1/down').catch((e: unknown) => e);

    expect((error as CraveApiError).status).toBe(504);
    expect((error as CraveApiError).message).toMatch(/HTTP 504/);
  });
});
