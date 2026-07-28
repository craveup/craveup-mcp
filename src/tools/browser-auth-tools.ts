import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { beginBrowserLogin, type BrowserLoginSession } from '@craveup/cli/auth';
import { z } from 'zod';
import type { CraveMcpConfig } from '../helpers/config.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

let pendingLogin: BrowserLoginSession | null = null;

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

/**
 * Browser OAuth is deliberately split into two MCP calls. The first call gives
 * the agent a Crave Up URL it can open for the user; the second completes the
 * loopback callback and persists the same keychain session used by the CLI.
 */
export function registerBrowserAuthTools(server: McpServer, config: CraveMcpConfig): void {
  server.registerTool(
    'start_crave_auth',
    {
      title: 'Sign in or sign up for Crave Up',
      description:
        'Start secure browser authentication for CLI and MCP access. Open the returned Crave Up ' +
        'URL for the user; they can sign in or create a free account without leaving the flow.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        pendingLogin?.cancel();
        pendingLogin = await beginBrowserLogin();
        return ok({
          environment: config.environment,
          dashboardUrl: config.dashboardBaseUrl,
          oauthIssuer: config.oauthIssuer,
          authorizationUrl: pendingLogin.authorizeUrl,
          callbackUrl: pendingLogin.redirectUri,
          nextTool: 'complete_crave_auth',
          message:
            'Open authorizationUrl in the user browser. After sign-in or sign-up finishes, call complete_crave_auth.',
        });
      } catch (error) {
        pendingLogin = null;
        return fail(error);
      }
    },
  );

  server.registerTool(
    'complete_crave_auth',
    {
      title: 'Complete Crave Up authentication',
      description:
        'Complete the browser login started by start_crave_auth and save the shared CLI/MCP session securely.',
      inputSchema: z.object({}),
    },
    async () => {
      const login = pendingLogin;
      if (!login) {
        return fail(new Error('No browser login is pending. Call start_crave_auth and open its URL first.'));
      }

      try {
        const credentials = await login.complete();
        const identity = credentials.user.email ?? credentials.user.name ?? credentials.user.userId;
        return ok({
          signedIn: true,
          environment: config.environment,
          dashboardUrl: config.dashboardBaseUrl,
          identity,
          message: 'Crave Up authentication is ready for both MCP and the CLI.',
        });
      } catch (error) {
        return fail(error);
      } finally {
        if (pendingLogin === login) pendingLogin = null;
      }
    },
  );

  server.registerTool(
    'cancel_crave_auth',
    {
      title: 'Cancel Crave Up authentication',
      description: 'Cancel a pending browser authentication flow and close its local callback.',
      inputSchema: z.object({}),
    },
    async () => {
      const hadPendingLogin = Boolean(pendingLogin);
      pendingLogin?.cancel();
      pendingLogin = null;
      return ok({ canceled: hadPendingLogin, environment: config.environment });
    },
  );
}
