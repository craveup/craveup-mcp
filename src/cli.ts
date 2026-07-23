#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './index.js';

async function main() {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  // stderr only — stdout carries the MCP protocol.
  console.error('Crave MCP server running on stdio');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
