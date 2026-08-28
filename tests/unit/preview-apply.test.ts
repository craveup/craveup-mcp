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

function structured(result: Awaited<ReturnType<Client['callTool']>>) {
  return (result as CallToolResult).structuredContent as Record<string, unknown>;
}

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const server = createServer(config);
  client = new Client({ name: 'preview-test-client', version: '0.0.1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('digest-bound preview and apply', () => {
  it('defaults review-required mutations to a side-effect-free dry run', async () => {
    const preview = await client.callTool({
      name: 'set_menu_active',
      arguments: { locationId: 'loc-1', menuId: 'menu-1', isActive: true },
    });

    expect(preview.isError).toBeFalsy();
    expect(structured(preview)).toMatchObject({
      mode: 'dry-run',
      status: 'ready',
      operation: 'set_menu_active',
      changes: [{ resource: 'set_menu_active', action: 'update' }],
      data: { idempotencyStrategy: 'state-convergent' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('applies only the exact reviewed arguments and digest', async () => {
    const args = { locationId: 'loc-1', menuId: 'menu-1', isActive: true };
    const preview = await client.callTool({ name: 'set_menu_active', arguments: args });
    const planDigest = structured(preview).planDigest as string;

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const applied = await client.callTool({
      name: 'set_menu_active',
      arguments: { ...args, mode: 'apply', planDigest },
    });

    expect(applied.isError).toBeFalsy();
    expect(structured(applied)).toMatchObject({
      mode: 'apply',
      status: 'applied',
      planDigest,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('blocks a missing or stale digest before any mutation', async () => {
    const missing = await client.callTool({
      name: 'set_menu_active',
      arguments: {
        locationId: 'loc-1',
        menuId: 'menu-1',
        isActive: true,
        mode: 'apply',
      },
    });
    expect(missing.isError).toBe(true);

    const preview = await client.callTool({
      name: 'set_menu_active',
      arguments: { locationId: 'loc-1', menuId: 'menu-1', isActive: true },
    });
    const stale = await client.callTool({
      name: 'set_menu_active',
      arguments: {
        locationId: 'loc-1',
        menuId: 'menu-1',
        isActive: false,
        mode: 'apply',
        planDigest: structured(preview).planDigest,
      },
    });

    expect(stale.isError).toBe(true);
    expect(JSON.stringify(stale)).toContain('plan digest');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires a separate confirmation token for destructive operations', async () => {
    const preview = await client.callTool({
      name: 'delete_product',
      arguments: { locationId: 'loc-1', productId: 'product-1' },
    });
    const plan = structured(preview);

    const blocked = await client.callTool({
      name: 'delete_product',
      arguments: {
        locationId: 'loc-1',
        productId: 'product-1',
        mode: 'apply',
        planDigest: plan.planDigest,
      },
    });
    expect(blocked.isError).toBe(true);
    expect(plan.nextActions).toContain('Confirm with: APPLY DELETE_PRODUCT');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not impose preview/apply fields on read-only tools', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ menus: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const result = await client.callTool({ name: 'list_menus', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('blocks operations whose authoritative idempotency is unverified', async () => {
    const preview = await client.callTool({
      name: 'create_location',
      arguments: { name: 'Second Kitchen' },
    });

    expect(preview.isError).toBe(true);
    expect(structured(preview)).toMatchObject({
      operation: 'create_location',
      mode: 'dry-run',
      status: 'blocked',
      changes: [{ action: 'none' }],
      data: { idempotencyStrategy: 'unverified' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
