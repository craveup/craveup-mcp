import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const KEYCHAIN_SERVICE = 'craveup-cli';
const DEFAULT_OAUTH_ISSUER = 'https://clerk.craveup.com';
const FALLBACK_FILE = path.join(homedir(), '.config', 'craveup', 'credentials.json');

interface OAuthCredentials {
  method: 'oauth';
  tokens: { accessToken: string; refreshToken?: string; expiresAt: number };
  user: { userId: string; email?: string; name?: string };
  issuer: string;
}

function oauthIssuer(env: NodeJS.ProcessEnv = process.env): string {
  return (env.CRAVEUP_OAUTH_ISSUER ?? DEFAULT_OAUTH_ISSUER).replace(/\/+$/, '');
}

function keychainAccount(env: NodeJS.ProcessEnv = process.env): string {
  return new URL(oauthIssuer(env)).host;
}

/** Load the access token from craveup CLI credentials (keychain or ~/.config/craveup). */
export async function loadCliAccessToken(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const raw = await readCredentialsRaw(env);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as OAuthCredentials;
    if (data?.method !== 'oauth' || !data.tokens?.accessToken) return null;
    if (data.issuer !== oauthIssuer(env)) return null;
    if (data.tokens.expiresAt <= Date.now()) return null;
    return data.tokens.accessToken;
  } catch {
    return null;
  }
}

async function readCredentialsRaw(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  if (platform() === 'darwin') {
    try {
      const { stdout } = await execFileAsync('security', [
        'find-generic-password',
        '-s',
        KEYCHAIN_SERVICE,
        '-a',
        keychainAccount(env),
        '-w',
      ]);
      return stdout.trim();
    } catch {
      // fall through
    }
  }
  try {
    return await readFile(FALLBACK_FILE, 'utf8');
  } catch {
    return null;
  }
}

export async function resolveAccessToken(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const fromEnv = env.CRAVEUP_ACCESS_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const fromCli = await loadCliAccessToken(env);
  if (fromCli) return fromCli;
  throw new Error(
    'No Crave session. Run `craveup login` in a terminal, or set CRAVEUP_ACCESS_TOKEN for the MCP server.',
  );
}
