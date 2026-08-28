import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';
import { createMutationInventory } from '../../src/auth/policy-digest.js';
import { createServer } from '../../src/index.js';
import { MCP_VERSION } from '../../src/version.js';

describe('MCP runtime capabilities', () => {
  it('exposes versions and fail-closed compatibility status without credentials', async () => {
    const server = createServer({
      environment: 'sandbox',
      baseUrl: 'https://api.example.com',
      adminBaseUrl: 'https://admin.example.com',
      dashboardBaseUrl: 'https://sandbox.dashboard.craveup.com',
      oauthIssuer: 'https://refined-mosquito-31.clerk.accounts.dev',
      expectedApiKeyPrefix: 'crv_test_',
    });
    const client = new Client({ name: 'capabilities-test', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const result = (await client.callTool({
      name: 'get_mcp_capabilities',
      arguments: {},
    })) as CallToolResult;

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      status: 'applied',
      data: {
        environment: 'sandbox',
        mcpVersion: MCP_VERSION,
        cliVersion: null,
        toolPolicy: {
          digest: createMutationInventory().policyDigest,
        },
        projectGeneration: { available: false, registryDigest: null },
        apiCompatibility: { status: 'unratified', supportedRange: null },
        asynchronousOperations: {
          boundedJobs: false,
          opaqueCursorPagination: false,
        },
      },
    });
  });
});
