#!/usr/bin/env node
/** Read-only Crave MCP smoke test (list_menus + get_product). */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

for (const name of ['CRAVEUP_API_KEY', 'CRAVEUP_LOCATION_ID', 'CRAVEUP_BASE_URL']) {
  if (!process.env[name]) {
    console.error(`${name} is required`);
    process.exit(1);
  }
}

const client = new Client({ name: 'craveup-mcp-smoke', version: '0.0.1' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(here, '..', 'dist', 'cli.js')],
    env: { ...process.env },
  }),
);

const { tools } = await client.listTools();
console.log(`[smoke] tools: ${tools.map((t) => t.name).join(', ')}`);

const listResult = await client.callTool({ name: 'list_menus', arguments: {} });
if (listResult.isError) {
  console.error('[smoke] list_menus FAILED:', listResult.content[0]?.text);
  process.exit(1);
}
const bundle = JSON.parse(listResult.content[0].text);
const menu = bundle.menus?.[0];
const products = menu.categories.flatMap((c) => c.products);
console.log(
  `[smoke] "${menu.name}": ${menu.categories.length} categories, ${products.length} products`,
);

const sample = products[0];
const productResult = await client.callTool({
  name: 'get_product',
  arguments: { productId: sample.id },
});
if (productResult.isError) {
  console.error('[smoke] get_product FAILED:', productResult.content[0]?.text);
  process.exit(1);
}
const editorView = JSON.parse(productResult.content[0].text);
console.log(
  `[smoke] get_product "${editorView.name}": price=${editorView.price}, availability=${editorView.availability}`,
);
console.log('[smoke] PASS');
await client.close();
