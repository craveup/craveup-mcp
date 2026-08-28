export type CliAction = 'help' | 'serve' | 'version';

export const MCP_CLI_HELP = `Usage: craveup-mcp [options]

Run the Crave MCP server over stdio.

Options:
  -h, --help       Show this help message
  -v, --version    Show the package version

Set CRAVEUP_ENVIRONMENT to sandbox or production before starting the server.`;

export function parseCliAction(args: readonly string[]): CliAction {
  if (args.length === 0) return 'serve';
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) return 'help';
  if (args.length === 1 && (args[0] === '--version' || args[0] === '-v')) return 'version';
  throw new Error(`Unknown argument: ${args.join(' ')}. Run craveup-mcp --help for usage.`);
}
