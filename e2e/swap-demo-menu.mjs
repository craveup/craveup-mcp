#!/usr/bin/env node
/** Import Demo Bistro menu into the location's active "Our Menu" shell. */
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

const raw = JSON.parse(await readFile(join(here, 'demo-menu.json'), 'utf8'));
const payload = {
  ...raw,
  menu: {
    name: 'Our Menu',
    description: 'Demo Bistro — teriyaki, bento, sushi, sides, and beverages.',
    isActive: true,
  },
};

const client = new Client({ name: 'demo-swap', version: '0.0.1' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(here, '..', 'dist', 'cli.js')],
    env: { ...process.env },
  }),
);

console.log('[swap] importing into active menu "Our Menu"…');
const importResult = await client.callTool({ name: 'import_menu', arguments: payload });
if (importResult.isError) {
  console.error('[swap] import_menu FAILED:', importResult.content[0]?.text);
  process.exit(1);
}
console.log('[swap] import:', importResult.content[0]?.text);

const listResult = await client.callTool({ name: 'list_menus', arguments: {} });
if (listResult.isError) {
  console.error('[swap] list_menus FAILED:', listResult.content[0]?.text);
  process.exit(1);
}
const bundle = JSON.parse(listResult.content[0].text);
const served = bundle.menus[0];
const products = served.categories.flatMap((c) => c.products);
console.log(
  `[swap] storefront: "${served.name}" — ${served.categories.length} categories, ${products.length} products`,
);
console.log(`[swap] categories: ${served.categories.map((c) => c.name).join(', ')}`);

const chicken = products.find((p) => p.name === 'Chicken Teriyaki');
if (!chicken || chicken.price !== '8.99') {
  console.error('[swap] FAIL — Chicken Teriyaki missing or wrong price:', chicken);
  process.exit(1);
}
if (products.length < 30) {
  console.error(`[swap] FAIL — expected ~36 products, got ${products.length}`);
  process.exit(1);
}

console.log('[swap] PASS — live menu is Demo Bistro');
await client.close();
