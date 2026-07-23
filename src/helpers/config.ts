export interface CraveMcpConfig {
  apiKey?: string;
  baseUrl: string;
  defaultLocationId?: string;
}

export const DEFAULT_BASE_URL = 'https://api.craveup.com';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CraveMcpConfig {
  const apiKey = env.CRAVEUP_API_KEY?.trim() || undefined;
  if (apiKey && !apiKey.startsWith('crv_')) {
    throw new Error('CRAVEUP_API_KEY must be a Crave merchant API key (crv_test_… or crv_live_…).');
  }

  return {
    apiKey,
    baseUrl: (env.CRAVEUP_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    defaultLocationId: env.CRAVEUP_LOCATION_ID || undefined,
  };
}
