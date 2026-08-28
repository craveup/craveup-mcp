import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../../src/index.js';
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

let client: Client;
let fetchMock: ReturnType<typeof vi.fn>;

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'session-token');
  vi.stubEnv('CRAVEUP_DISABLE_CLI_SESSION', 'true');
  vi.stubEnv('CRAVEUP_ENVIRONMENT', 'sandbox');

  const server = createServer(config);
  client = new Client({ name: 'structured-test-client', version: '0.0.1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('governed MCP transport', () => {
  it('publishes one versioned output contract and policy metadata for every tool', async () => {
    const { tools } = await client.listTools();
    expect(tools).not.toHaveLength(0);
    for (const tool of tools) {
      expect(tool.outputSchema).toMatchObject({ type: 'object' });
      expect(tool._meta).toMatchObject({
        'craveup/policyVersion': 1,
        'craveup/operation': tool.name,
        'craveup/idempotencyStrategy': expect.any(String),
      });
      const inventoryStrategy = tool._meta?.['craveup/idempotencyStrategy'];
      expect(tool.annotations?.idempotentHint).toBe(
        ['not-applicable', 'local-convergent', 'state-convergent', 'server-upsert'].includes(
          String(inventoryStrategy),
        ),
      );
    }
  });

  it('returns matching text and structured content without leaking nested secrets', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        menus: [{ id: 'menu-1', apiKey: 'crv_test_leak', ownerEmail: 'guest@example.com' }],
      }),
    );

    const result = await client.callTool({ name: 'list_menus', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      schemaVersion: 1,
      environment: 'sandbox',
      operation: 'list_menus',
      mode: 'apply',
      status: 'applied',
    });
    const immediate = result as CallToolResult;
    expect(immediate.content[0]).toEqual({
      type: 'text',
      text: JSON.stringify(result.structuredContent, null, 2),
    });
    expect(JSON.stringify(result)).not.toContain('crv_test_leak');
    expect(JSON.stringify(result)).not.toContain('guest@example.com');
  });

  it('uses the same blocked envelope for safe errors', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { message: 'Bearer private-token' }));
    const result = await client.callTool({
      name: 'get_product',
      arguments: { productId: 'product-1' },
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      operation: 'get_product',
      status: 'blocked',
    });
    expect(JSON.stringify(result)).not.toContain('private-token');
  });

  it('blocks organization creation without durable idempotency and cannot request key minting', async () => {
    const { tools } = await client.listTools();
    const createOrganization = tools.find(({ name }) => name === 'create_organization');
    expect(createOrganization?.inputSchema).toMatchObject({
      properties: {
        mintApiKey: { const: false, default: false },
      },
    });
    const preview = await client.callTool({
      name: 'create_organization',
      arguments: { country: 'US', name: 'Crave Kitchen' },
    });
    expect(preview.isError).toBe(true);
    expect(preview.structuredContent).toMatchObject({
      status: 'blocked',
      data: { idempotencyStrategy: 'unverified' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns a contact-free customer-management projection', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        customers: [
          {
            id: 'customer-1',
            email: 'guest@example.com',
            phone: '+14155550123',
            name: 'Guest Customer',
            orders: 3,
          },
        ],
        total: 1,
      }),
    );

    const result = await client.callTool({
      name: 'list_customers',
      arguments: { locationId: 'loc-default' },
    });
    expect(JSON.stringify(result)).not.toContain('guest@example.com');
    expect(JSON.stringify(result)).not.toContain('+14155550123');
    expect(result.structuredContent).toMatchObject({
      data: { customers: [{ id: 'customer-1', name: 'Guest Customer', orders: 3 }] },
    });
  });
});
