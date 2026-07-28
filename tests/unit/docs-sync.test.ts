/**
 * Documentation drift guard.
 *
 * The tool surface is documented in three places that ship independently:
 * this package's README (npm page + the public craveup/craveup-mcp mirror) and
 * the hosted Mintlify guide. Adding a tool without touching them is silent —
 * these tests make it loud.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/helpers/config.js';
import { createServer } from '../../src/index.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readmePath = path.join(packageRoot, 'README.md');
const packageJsonPath = path.join(packageRoot, 'package.json');
// Absent in the public mirror, which snapshots packages/mcp alone.
const guidePath = path.resolve(
  packageRoot,
  '../../apps/api-docs/guides/ai/craveup-mcp-server.mdx',
);

let toolNames: string[] = [];

beforeAll(async () => {
  const server = createServer(
    loadConfig({
      CRAVEUP_ENVIRONMENT: 'sandbox',
      CRAVEUP_API_KEY: 'crv_test_key',
    }),
  );
  const client = new Client({ name: 'docs-sync', version: '0.0.1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const { tools } = await client.listTools();
  toolNames = tools.map((tool) => tool.name);
});

const undocumentedIn = (contents: string): string[] =>
  toolNames.filter((name) => !contents.includes(name));

describe('README stays in sync with the tool registry', () => {
  it('names every registered tool', () => {
    expect(undocumentedIn(readFileSync(readmePath, 'utf8'))).toEqual([]);
  });

  it('states the real tool count in the badge and the feature list', () => {
    const readme = readFileSync(readmePath, 'utf8');
    const badge = readme.match(/badge\/Tools-(\d+)-/);
    expect(badge?.[1]).toBe(String(toolNames.length));
    expect(readme).toContain(`**${toolNames.length} Tools in`);
  });

  it('advertises the version this package will publish', () => {
    const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string };
    const badge = readFileSync(readmePath, 'utf8').match(/npm-%40craveup%2Fmcp%40([\d.]+)-/);
    expect(badge?.[1]).toBe(version);
  });
});

describe('hosted guide stays in sync with the tool registry', () => {
  it.skipIf(!existsSync(guidePath))('names every registered tool', () => {
    expect(undocumentedIn(readFileSync(guidePath, 'utf8'))).toEqual([]);
  });
});
