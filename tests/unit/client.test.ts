import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CraveAdminClient } from '../../src/clients/admin-client.js';
import { CraveApiError, CraveClient } from '../../src/clients/crave-client.js';
import { encodeApiPathSegment } from '../../src/helpers/api-path.js';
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

async function listen(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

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
  it('rejects raw traversal paths before sending a credential', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const client = new CraveClient(config);

    await expect(
      client.request('/api/v1/locations/../organizations/target', {
        method: 'DELETE',
      }),
    ).rejects.toThrow(/dot segments/i);
    await expect(
      new CraveAdminClient(config.adminBaseUrl, 'customer-jwt').request(
        '/api/v1/locations/%2e%2e/organizations/target',
        { method: 'DELETE' },
      ),
    ).rejects.toThrow(/dot segments/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('encodes caller-controlled values as one path segment', () => {
    expect(encodeApiPathSegment('../organizations/target')).toBe(
      '..%2Forganizations%2Ftarget',
    );
    expect(() => encodeApiPathSegment('..')).toThrow(/dot segments/i);
  });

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

  it('rejects redirects in the bearer-authenticated admin client', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, {}));

    await new CraveAdminClient(config.adminBaseUrl, 'customer-jwt').request('/api/v1/test');

    expect(fetchMock.mock.calls[0]![1]?.redirect).toBe('error');
  });

  it('defaults to GET without a body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, {}));

    await new CraveClient(config).request('/api/v1/read');
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
  });

  it('strips caller-supplied API keys from public requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, {}));

    await new CraveClient(config).request('/api/v1/storefront/read', {
      auth: 'public',
      headers: { 'x-api-key': 'caller-secret' },
    });

    const headers = fetchMock.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(Object.keys(headers).some((name) => name.toLowerCase() === 'x-api-key')).toBe(false);
    expect(JSON.stringify(headers)).not.toContain('caller-secret');
  });

  it('rejects redirects before a private API key can reach another origin', async () => {
    let targetRequests = 0;
    const target = await listen((_request, response) => {
      targetRequests += 1;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ ok: true }));
    });
    const source = await listen((_request, response) => {
      response.statusCode = 302;
      response.setHeader('Location', `${target.origin}/capture`);
      response.end();
    });

    try {
      const client = new CraveClient({ ...config, baseUrl: source.origin });
      await expect(client.request('/redirect')).rejects.toThrow();
      expect(targetRequests).toBe(0);
    } finally {
      await source.close();
      await target.close();
    }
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
