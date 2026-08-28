import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CraveMcpConfig } from '../helpers/config.js';
import { runtimeCapabilities } from '../runtime-capabilities.js';

export function registerCapabilityTools(
  server: McpServer,
  config: Pick<CraveMcpConfig, 'environment'>,
): void {
  server.registerTool(
    'get_mcp_capabilities',
    {
      title: 'Get Crave MCP compatibility status',
      description:
        'Return safe runtime versions, the tool-policy digest, and fail-closed capability blockers. ' +
        'Use this before project generation or long-running automation.',
      inputSchema: z.object({}),
    },
    async () => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(runtimeCapabilities(config.environment), null, 2),
        },
      ],
    }),
  );
}
