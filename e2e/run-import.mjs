#!/usr/bin/env node
/**
 * End-to-end driver: spawns the built craveup-mcp server over stdio (exactly
 * how an MCP client like Cursor or Claude would), imports the demo
 * Japan menu, and reads it back through list_menus.
 *
 *   CRAVEUP_API_KEY=… CRAVEUP_LOCATION_ID=… CRAVEUP_BASE_URL=http://127.0.0.1:8010 \
 *     node e2e/run-import.mjs
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = dirname(fileURLToPath(import.meta.url));

for (const name of ['CRAVEUP_API_KEY', 'CRAVEUP_LOCATION_ID', 'CRAVEUP_BASE_URL']) {
  if (!process.env[name]) {
    console.error(`${name} is required`);
    process.exit(1);
  }
}

const menu = JSON.parse(await readFile(join(here, 'demo-menu.json'), 'utf8'));

const client = new Client({ name: 'e2e-driver', version: '0.0.1' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(here, '..', 'dist', 'cli.js')],
    env: { ...process.env },
  }),
);

const { tools } = await client.listTools();
console.log(`[e2e] mcp tools: ${tools.map((t) => t.name).join(', ')}`);

const importResult = await client.callTool({ name: 'import_menu', arguments: menu });
if (importResult.isError) {
  console.error('[e2e] import_menu FAILED:', importResult.content[0]?.text);
  process.exit(1);
}
const imported = JSON.parse(importResult.content[0].text);
console.log('[e2e] import_menu counts:', JSON.stringify(imported.counts));

const listResult = await client.callTool({ name: 'list_menus', arguments: {} });
if (listResult.isError) {
  console.error('[e2e] list_menus FAILED:', listResult.content[0]?.text);
  process.exit(1);
}
const bundle = JSON.parse(listResult.content[0].text);
const served = bundle.menus[0];
const products = served.categories.flatMap((c) => c.products);
console.log(
  `[e2e] storefront serves menu "${served.name}" with ${served.categories.length} categories, ${products.length} products`,
);
console.log(`[e2e] categories: ${served.categories.map((c) => c.name).join(', ')}`);

// Sanity assertions
const expectCategories = ['Teriyaki', 'Bento', 'Sushi', 'Sides', 'Beverages'];
const gotCategories = served.categories.map((c) => c.name);
if (JSON.stringify(gotCategories) !== JSON.stringify(expectCategories)) {
  console.error('[e2e] FAIL category mismatch:', gotCategories);
  process.exit(1);
}
const chicken = products.find((p) => p.name === 'Chicken Teriyaki');
if (!chicken || chicken.price !== '8.99' || !chicken.images?.[0]?.includes('craveup.com')) {
  console.error('[e2e] FAIL Chicken Teriyaki not served correctly:', chicken);
  process.exit(1);
}
if (products.length !== 36) {
  console.error(`[e2e] FAIL expected 36 products, got ${products.length}`);
  process.exit(1);
}

console.log('[e2e] PASS — menu imported via MCP and served by the storefront API');
await client.close();
