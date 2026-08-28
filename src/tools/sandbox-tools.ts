import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CraveAdminClient } from '../clients/admin-client.js';
import { encodeApiPathSegment } from '../helpers/api-path.js';
import type { CraveMcpConfig } from '../helpers/config.js';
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
  content: [
    {
      type: 'text',
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

const run = async (fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
};

function sandboxAdminBaseUrl(config: CraveMcpConfig) {
  if (config.environment !== 'sandbox') {
    throw new Error('Refusing sandbox write: start the MCP server with CRAVEUP_ENVIRONMENT=sandbox.');
  }
  return config.adminBaseUrl;
}

export function registerSandboxTools(server: McpServer, config: CraveMcpConfig): void {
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
        const admin = new CraveAdminClient(sandboxAdminBaseUrl(config), token);
        const result = await admin.request<Record<string, unknown>>(
          `/api/v1/locations/${encodeApiPathSegment(locationId)}/analytics/demo-seed`,
          {
            body: { confirmationSlug },
          },
        );
        return { environment: config.environment, ...result };
      }),
  );
}
