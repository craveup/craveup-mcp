#!/usr/bin/env node
/**
 * Prod smoke test for @craveup/mcp — read-only where possible.
 *
 *   CRAVEUP_ENVIRONMENT=production CRAVEUP_API_KEY=crv_live_… CRAVEUP_LOCATION_ID=… \
 *     node e2e/prod-smoke.mjs
 *
 * Without a valid key, still verifies MCP wiring and prod API reachability (401).
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = dirname(fileURLToPath(import.meta.url));
const baseUrl = (process.env.CRAVEUP_BASE_URL || 'https://api.craveup.com').replace(/\/+$/, '');
const apiKey = process.env.CRAVEUP_API_KEY || 'crv_live_invalid_smoke';
const locationId = process.env.CRAVEUP_LOCATION_ID || '000000000000000000000000';

const client = new Client({ name: 'prod-smoke', version: '0.0.1' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(here, '..', 'dist', 'cli.js')],
    env: {
      ...process.env,
      CRAVEUP_ENVIRONMENT: 'production',
      CRAVEUP_API_KEY: apiKey,
      CRAVEUP_LOCATION_ID: locationId,
      CRAVEUP_BASE_URL: baseUrl,
    },
  }),
);

const { tools } = await client.listTools();
console.log(`[prod-smoke] tools (${tools.length}): ${tools.map((t) => t.name).join(', ')}`);

const guide = await client.callTool({
  name: 'get_integration_guide',
  arguments: { topic: 'storefront-setup' },
});
if (guide.isError) throw new Error(String(guide.content[0]?.text));
console.log(`[prod-smoke] get_integration_guide: ${String(guide.content[0]?.text).slice(0, 80)}…`);

const list = await client.callTool({ name: 'list_menus', arguments: {} });
const listText = String(list.content[0]?.text ?? '');
if (list.isError) {
  console.log(`[prod-smoke] list_menus (expected without valid key): ${listText}`);
} else {
  const bundle = JSON.parse(listText);
  const menu = bundle.menus?.[0];
  const productCount = menu?.categories?.flatMap((c) => c.products)?.length ?? 0;
  console.log(
    `[prod-smoke] list_menus OK — "${menu?.name ?? 'menu'}" with ${productCount} products @ ${baseUrl}`,
  );
}

await client.close();
console.log('[prod-smoke] done');
