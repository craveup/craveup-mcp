import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CraveAdminClient, CraveAdminError } from '../clients/admin-client.js';
import { ONBOARDING_FLOW } from '../handlers/onboarding.js';
import type { CraveMcpConfig } from '../helpers/config.js';
import { resolveAccessToken } from '../helpers/session.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

type CreateOrganizationResult = {
  success: true;
  organizationId: string;
  merchantId: string;
  locationId: string;
  locationName: string;
  apiKey: string | null;
  warnings: Array<{
    code: 'API_KEY_MINT_FAILED';
    recovery: 'CREATE_FROM_DEVELOPERS';
  }>;
};

const ok = (payload: unknown): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
});

const fail = (error: unknown): ToolResult => ({
  isError: true,
  content: [
    {
      type: 'text',
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

const run = async (
  environment: CraveMcpConfig['environment'],
  fn: () => Promise<unknown>,
): Promise<ToolResult> => {
  try {
    const payload = await fn();
    return ok(
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { environment, ...payload }
        : { environment, data: payload },
    );
  } catch (error) {
    return fail(error);
  }
};

async function adminClient(config: CraveMcpConfig): Promise<CraveAdminClient> {
  const token = await resolveAccessToken();
  return new CraveAdminClient(config.adminBaseUrl, token);
}

async function upsertEnvFile(
  projectPath: string,
  values: Record<string, string>,
  removeKeys: readonly string[] = [],
): Promise<string> {
  // Validate the target before writing: only write `.env` into a directory the
  // caller actually points at. Reject non-existent paths or non-directories so a
  // malformed/hostile `projectPath` cannot land the file somewhere unexpected.
  const resolvedDir = path.resolve(projectPath);
  const dirStat = await stat(resolvedDir).catch(() => null);
  if (!dirStat || !dirStat.isDirectory()) {
    throw new Error(`projectPath is not an existing directory: ${projectPath}`);
  }

  const envPath = path.join(resolvedDir, '.env');
  let existing = '';
  try {
    existing = await readFile(envPath, 'utf8');
  } catch {
    // new file
  }

  const lines = existing.split(/\r?\n/);
  const keysWritten = new Set<string>();
  const keysToRemove = new Set(removeKeys);

  const merged = lines.flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) return [line];
    const key = trimmed.slice(0, trimmed.indexOf('=')).trim();
    if (keysToRemove.has(key)) return [];
    if (key in values) {
      keysWritten.add(key);
      return [`${key}=${values[key]}`];
    }
    return [line];
  });

  for (const [key, value] of Object.entries(values)) {
    if (!keysWritten.has(key)) merged.push(`${key}=${value}`);
  }

  const body = merged.join('\n').replace(/\n*$/, '\n');
  await writeFile(envPath, body, 'utf8');
  return envPath;
}

export function registerOnboardingTools(server: McpServer, config: CraveMcpConfig): void {
  server.registerTool(
    'get_onboarding_flow',
    {
      title: 'Crave Up NL onboarding checklist',
      description:
        'How to take a restaurant repo from zero to a live Crave-powered app in one chat: ' +
        'login → create org → connect .env → import menu → run.',
      inputSchema: z.object({}),
    },
    async () => ({
      content: [{ type: 'text' as const, text: ONBOARDING_FLOW }],
    }),
  );

  server.registerTool(
    'whoami',
    {
      title: 'Check Crave login session',
      description:
        'Verify the MCP server can read a craveup login session (CLI keychain or CRAVEUP_ACCESS_TOKEN).',
      inputSchema: z.object({}),
    },
    async () =>
      run(config.environment, async () => {
        await resolveAccessToken();
        let sessionContext: Record<string, unknown> | undefined;
        let contextStatus: string | undefined;
        try {
          const admin = await adminClient(config);
          sessionContext = await admin.request<Record<string, unknown>>(
            '/api/v1/auth/session-context',
          );
        } catch (error) {
          if (!(error instanceof CraveAdminError) || error.status !== 404) {
            throw error;
          }
          contextStatus =
            error instanceof Error
              ? `Session context unavailable: ${error.message}`
              : String(error);
        }
        return {
          signedIn: true,
          source: process.env.CRAVEUP_ACCESS_TOKEN ? 'env' : 'craveup-cli',
          endpoints: {
            dashboard: config.dashboardBaseUrl,
            api: config.baseUrl,
            adminApi: config.adminBaseUrl,
            oauthIssuer: config.oauthIssuer,
          },
          defaultLocationId: config.defaultLocationId,
          sessionContext,
          contextStatus,
        };
      }),
  );

  server.registerTool(
    'create_organization',
    {
      title: 'Create a Crave merchant organization',
      description:
        'Create a new restaurant org (merchant + default location). Requires craveup login. ' +
        'MCP never mints or returns a plaintext API key; create scoped credentials in Business Manager.',
      inputSchema: {
        name: z.string().min(2).max(100).describe('Organization / brand name, e.g. "Demo Bistro"'),
        country: z.enum(['US', 'AE', 'AU', 'GB']).default('US'),
        mintApiKey: z
          .literal(false)
          .default(false)
          .describe('Must remain false. Create scoped credentials in Business Manager.'),
      },
    },
    async ({ name, country, mintApiKey }) =>
      run(config.environment, async () => {
        const admin = await adminClient(config);
        const created = await admin.request<CreateOrganizationResult>(
          '/api/v1/auth/create-organization',
          {
            body: { name, country, mintApiKey },
          },
        );
        if (created.warnings.some(({ code }) => code === 'API_KEY_MINT_FAILED')) {
          return {
            ...created,
            nextAction:
              'Create an API key from Dashboard > Developers for the existing organization.',
          };
        }
        return created;
      }),
  );

  server.registerTool(
    'connect_project',
    {
      title: 'Wire a repo to Crave',
      description:
        'Write the public API origin and location ID into an Expo/React Native project .env. ' +
        'Browser and mobile storefronts connect directly without an API key.',
      inputSchema: {
        projectPath: z.string().describe('Absolute path to the app repo root'),
        locationId: z.string().describe('Crave location id from create_organization'),
        baseUrl: z
          .string()
          .optional()
          .describe('API base URL; omit for production api.craveup.com'),
      },
    },
    async ({ projectPath, locationId, baseUrl }) =>
      run(config.environment, async () => {
        const resolvedBaseUrl = (baseUrl ?? config.baseUrl).replace(/\/+$/, '');
        if (resolvedBaseUrl !== config.baseUrl) {
          throw new Error(
            `connect_project baseUrl must match the active ${config.environment} API host (${config.baseUrl}).`,
          );
        }
        const values: Record<string, string> = {
          EXPO_PUBLIC_CRAVEUP_API_URL: resolvedBaseUrl,
          EXPO_PUBLIC_CRAVEUP_LOCATION_ID: locationId,
        };
        const envFile = await upsertEnvFile(projectPath, values, [
          'EXPO_PUBLIC_CRAVEUP_API_KEY',
          'EXPO_PUBLIC_CRAVEUP_BASE_URL',
        ]);
        return { envFile, keys: Object.keys(values) };
      }),
  );
}
