import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import { MCP_VERSION } from '../../src/version.js';

describe('MCP package metadata', () => {
  it('uses the package version in the protocol handshake', () => {
    expect(MCP_VERSION).toBe(packageJson.version);
  });
});
