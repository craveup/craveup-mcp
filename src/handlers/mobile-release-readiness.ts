import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { MOBILE_RELEASE_WORKFLOWS, type MobileReleaseTarget } from '../clients/eas-workflow-client.js';

interface JsonRecord {
  [key: string]: unknown;
}

interface ReleaseCheck {
  id: string;
  status: 'pass' | 'warning' | 'fail';
  message: string;
}

export async function inspectMobileReleaseReadiness(
  projectDirectory: string,
  target: MobileReleaseTarget,
  env: NodeJS.ProcessEnv = process.env,
) {
  const projectPath = path.resolve(projectDirectory);
  const checks: ReleaseCheck[] = [];
  const packageJson = await readJson(path.join(projectPath, 'package.json'));
  checks.push(
    packageJson ? pass('package-json', 'Found package.json.') : fail('package-json', 'package.json is missing.'),
  );

  const appConfigName = await firstExisting(projectPath, [
    'app.json',
    'app.config.js',
    'app.config.ts',
    'app.config.mjs',
    'app.config.cjs',
  ]);
  checks.push(
    appConfigName ? pass('app-config', `Found ${appConfigName}.`) : fail('app-config', 'No Expo app config was found.'),
  );

  const appJson = appConfigName === 'app.json' ? await readJson(path.join(projectPath, appConfigName)) : null;
  const expo = asRecord(appJson?.expo);
  const platform = asRecord(target === 'ios-testflight' ? expo.ios : expo.android);
  const identifier = target === 'ios-testflight' ? platform.bundleIdentifier : platform.package;
  if (appConfigName === 'app.json') {
    checks.push(
      typeof identifier === 'string' && identifier.length > 0
        ? pass('app-identifier', `Configured app identifier: ${identifier}.`)
        : fail(
            'app-identifier',
            target === 'ios-testflight' ? 'expo.ios.bundleIdentifier is missing.' : 'expo.android.package is missing.',
          ),
    );
  } else if (appConfigName) {
    checks.push(warning('app-identifier', `App identifier cannot be verified statically from ${appConfigName}.`));
  }

  const easJson = await readJson(path.join(projectPath, 'eas.json'));
  const buildProduction = asRecord(asRecord(easJson?.build).production);
  checks.push(
    Object.keys(buildProduction).length > 0
      ? pass('production-build', 'Found the EAS production build profile.')
      : fail('production-build', 'eas.json is missing build.production.'),
  );

  if (target === 'android-internal') {
    const androidSubmit = asRecord(asRecord(asRecord(easJson?.submit).production).android);
    checks.push(
      androidSubmit.track === 'internal'
        ? pass('play-track', 'Google Play submission is restricted to the internal track.')
        : fail('play-track', 'eas.json submit.production.android.track must be internal.'),
    );
  }

  const projectId = asRecord(asRecord(expo.extra).eas).projectId;
  if (appConfigName === 'app.json') {
    checks.push(
      typeof projectId === 'string' && projectId.length > 0
        ? pass('eas-project', `Linked EAS project: ${projectId}.`)
        : fail('eas-project', 'extra.eas.projectId is required for MCP workflow dispatch.'),
    );
  }

  const workflowFile = MOBILE_RELEASE_WORKFLOWS[target];
  checks.push(
    (await exists(path.join(projectPath, '.eas', 'workflows', workflowFile)))
      ? pass('workflow', `Found .eas/workflows/${workflowFile}.`)
      : fail('workflow', `Missing .eas/workflows/${workflowFile}; run craveup apps configure.`),
  );
  checks.push(
    env.EXPO_TOKEN?.trim()
      ? pass('expo-token', 'EXPO_TOKEN is configured for MCP workflow automation.')
      : fail('expo-token', 'EXPO_TOKEN is missing from the MCP server environment.'),
  );

  return {
    projectPath,
    target,
    ready: checks.every((check) => check.status !== 'fail'),
    workflowFile,
    easProjectId: typeof projectId === 'string' ? projectId : null,
    checks,
    credentialBoundary:
      'Use a scoped Expo robot-user token. Apple password and 2FA stay in a visible user-controlled terminal.',
  };
}

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
}

async function readJson(filePath: string): Promise<JsonRecord | null> {
  try {
    return asRecord(JSON.parse(await readFile(filePath, 'utf8')) as unknown);
  } catch {
    return null;
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function firstExisting(directory: string, names: string[]): Promise<string | null> {
  for (const name of names) {
    if (await exists(path.join(directory, name))) return name;
  }
  return null;
}

const pass = (id: string, message: string): ReleaseCheck => ({
  id,
  status: 'pass',
  message,
});
const warning = (id: string, message: string): ReleaseCheck => ({
  id,
  status: 'warning',
  message,
});
const fail = (id: string, message: string): ReleaseCheck => ({
  id,
  status: 'fail',
  message,
});
