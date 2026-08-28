#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { MCP_CLI_HELP, parseCliAction } from './cli-options.js';
import { createServer, MCP_VERSION } from './index.js';

async function main() {
  const action = parseCliAction(process.argv.slice(2));
  if (action === 'help') {
    console.log(MCP_CLI_HELP);
    return;
  }
  if (action === 'version') {
    console.log(MCP_VERSION);
    return;
  }

  const server = createServer();
  await server.connect(new StdioServerTransport());
  // stderr only — stdout carries the MCP protocol.
  console.error('Crave MCP server running on stdio');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
