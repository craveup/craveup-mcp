import { describe, expect, it } from 'vitest';
import { MCP_CLI_HELP, parseCliAction } from '../../src/cli-options.js';

describe('MCP CLI options', () => {
  it.each([
    [['--help'], 'help'],
    [['-h'], 'help'],
    [['--version'], 'version'],
    [['-v'], 'version'],
    [[], 'serve'],
  ] as const)('maps %j to %s', (args, action) => {
    expect(parseCliAction(args)).toBe(action);
  });

  it('documents the required runtime environment without loading it', () => {
    expect(MCP_CLI_HELP).toContain('CRAVEUP_ENVIRONMENT');
    expect(MCP_CLI_HELP).toContain('sandbox or production');
  });

  it('rejects unsupported arguments with a discoverable recovery path', () => {
    expect(() => parseCliAction(['--wat'])).toThrow(/craveup-mcp --help/);
  });
});
