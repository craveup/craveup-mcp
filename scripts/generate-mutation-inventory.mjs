import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMutationInventory } from '../dist/auth/policy-digest.js';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inventoryPath = resolve(packageRoot, 'docs/mutation-inventory.json');
const expected = `${JSON.stringify(createMutationInventory(), null, 2)}\n`;
const check = process.argv.includes('--check');

if (check) {
  const actual = await readFile(inventoryPath, 'utf8').catch(() => '');
  if (actual !== expected) {
    throw new Error(
      'docs/mutation-inventory.json is stale. Run pnpm --filter @craveup/mcp generate:mutation-inventory.',
    );
  }
} else {
  await writeFile(inventoryPath, expected, 'utf8');
}
