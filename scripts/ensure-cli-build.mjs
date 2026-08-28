import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const requiredCliFiles = [
  'dist/services/auth.js',
  'dist/services/auth.d.ts',
  'dist/environment.js',
  'dist/environment.d.ts',
];

const scriptRoot = dirname(fileURLToPath(import.meta.url));

function parseCliPackageArgument(argv) {
  if (argv.length === 0) return undefined;
  if (argv.length !== 2 || argv[0] !== '--cli-package' || !argv[1]) {
    throw new Error('Usage: node scripts/ensure-cli-build.mjs [--cli-package <directory>]');
  }
  return resolve(argv[1]);
}

function hasRequiredBuild(cliRoot) {
  return requiredCliFiles.every((relativePath) => existsSync(resolve(cliRoot, relativePath)));
}

function resolveInstalledEntrypoints() {
  try {
    const resolvedFiles = [
      fileURLToPath(import.meta.resolve('@craveup/cli/auth')),
      fileURLToPath(import.meta.resolve('@craveup/cli/environment')),
    ];
    return resolvedFiles.every(
      (entrypoint) => existsSync(entrypoint) && existsSync(entrypoint.replace(/\.js$/, '.d.ts')),
    );
  } catch {
    return false;
  }
}

function readCliManifest(cliRoot) {
  const manifestPath = resolve(cliRoot, 'package.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Cannot build @craveup/cli: ${manifestPath} does not exist`);
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.name !== '@craveup/cli' || typeof manifest.scripts?.build !== 'string') {
    throw new Error(`${manifestPath} is not a buildable @craveup/cli package`);
  }
}

function runCliBuild(cliRoot) {
  const npmExecPath = process.env.npm_execpath;
  const command = npmExecPath ? process.execPath : 'pnpm';
  const args = npmExecPath
    ? [npmExecPath, '--dir', cliRoot, 'run', 'build']
    : ['--dir', cliRoot, 'run', 'build'];
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`@craveup/cli build exited with status ${result.status ?? 'unknown'}`);
  }
}

const explicitCliRoot = parseCliPackageArgument(process.argv.slice(2));
if (!explicitCliRoot && resolveInstalledEntrypoints()) process.exit(0);

const cliRoot = explicitCliRoot ?? resolve(scriptRoot, '../../cli');
readCliManifest(cliRoot);
if (!hasRequiredBuild(cliRoot)) runCliBuild(cliRoot);

if (!hasRequiredBuild(cliRoot)) {
  throw new Error('@craveup/cli build completed without all required JavaScript and declaration files');
}
