import { getValidAccessToken } from '@craveup/cli/auth';

let cliAccessTokenRequest: Promise<string | null> | null = null;

/** Load the access token from craveup CLI credentials (keychain or ~/.config/craveup). */
export async function loadCliAccessToken(): Promise<string | null> {
  const request = cliAccessTokenRequest ?? getValidAccessToken();
  cliAccessTokenRequest = request;
  try {
    return await request;
  } finally {
    if (cliAccessTokenRequest === request) cliAccessTokenRequest = null;
  }
}

export async function resolveAccessToken(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const fromEnv = env.CRAVEUP_ACCESS_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const fromCli =
    env.CRAVEUP_DISABLE_CLI_SESSION === 'true' ? null : await loadCliAccessToken();
  if (fromCli) return fromCli;
  throw new Error(
    'No Crave Up session. Call start_crave_auth, open its Crave Up URL, then call complete_crave_auth.',
  );
}
