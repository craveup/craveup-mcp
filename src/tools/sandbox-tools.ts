import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CraveAdminClient } from '../clients/admin-client.js';
import { resolveAccessToken } from '../helpers/session.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

const ok = (payload: unknown): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
});

const fail = (error: unknown): ToolResult => ({
  isError: true,
  content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
});

const run = async (fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
};

function sandboxAdminBaseUrl() {
  if (process.env.CRAVEUP_SANDBOX_MODE !== 'true') {
    throw new Error('Refusing sandbox write: set CRAVEUP_SANDBOX_MODE=true on the MCP server.');
  }

  const value = process.env.CRAVEUP_ADMIN_BASE_URL?.replace(/\/+$/, '');
  if (!value) {
    throw new Error('Refusing sandbox write: CRAVEUP_ADMIN_BASE_URL is required.');
  }

  const url = new URL(value);
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  const isNamedSandbox = /(sandbox|staging|dev)/i.test(url.hostname);
  if (!isLoopback && !isNamedSandbox) {
    throw new Error(`Refusing sandbox write against non-sandbox host: ${url.hostname}`);
  }

  return value;
}

export function registerSandboxTools(server: McpServer): void {
  server.registerTool(
    'seed_sandbox_analytics',
    {
      title: 'Seed sandbox analytics test data',
      description:
        'Create deterministic customers, orders, ratings, and storefront funnel events for the ' +
        "Alvin's Test Hospitality Group dev organization. This tool is idempotent and refuses " +
        'production hosts, production API processes, non-dev databases, and mismatched locations.',
      inputSchema: {
        locationId: z.string().min(1).describe('Exact dev location id returned by list_locations'),
        confirmationSlug: z.literal('alvins-test-hospitality-group'),
      },
    },
    async ({ locationId, confirmationSlug }) =>
      run(async () => {
        const token = await resolveAccessToken();
        const admin = new CraveAdminClient(sandboxAdminBaseUrl(), token);
        return admin.request(`/api/v1/locations/${locationId}/analytics/demo-seed`, {
          body: { confirmationSlug },
        });
      }),
  );
}
