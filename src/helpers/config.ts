import { resolveCraveEnvironment, validateApiKeyEnvironment, type CraveEnvironment } from '@craveup/cli/environment';

export interface CraveMcpConfig {
  environment: CraveEnvironment;
  apiKey?: string;
  baseUrl: string;
  adminBaseUrl: string;
  dashboardBaseUrl: string;
  oauthIssuer: string;
  expectedApiKeyPrefix: 'crv_test_' | 'crv_live_';
  defaultLocationId?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CraveMcpConfig {
  const profile = resolveCraveEnvironment(env, { requireExplicit: true });
  const apiKey = env.CRAVEUP_API_KEY?.trim() || undefined;
  if (apiKey) {
    validateApiKeyEnvironment(apiKey, profile);
  }

  return {
    environment: profile.environment,
    apiKey,
    baseUrl: profile.apiBaseUrl,
    adminBaseUrl: profile.adminApiBaseUrl,
    dashboardBaseUrl: profile.dashboardBaseUrl,
    oauthIssuer: profile.oauthIssuer,
    expectedApiKeyPrefix: profile.expectedApiKeyPrefix,
    defaultLocationId: env.CRAVEUP_LOCATION_ID || undefined,
  };
}
