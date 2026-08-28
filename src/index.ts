import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CraveClient } from './clients/crave-client.js';
import { installToolGovernance } from './governed-server.js';
import { loadConfig, type CraveMcpConfig } from './helpers/config.js';
import { registerBrowserAuthTools } from './tools/browser-auth-tools.js';
import { registerCapabilityTools } from './tools/capability-tools.js';
import { registerDiscountTools } from './tools/discount-tools.js';
import { registerGoLiveTools } from './tools/go-live-tools.js';
import { registerLocationSettingsTools } from './tools/location-settings-tools.js';
import { registerMobileReleaseTools } from './tools/mobile-release-tools.js';
import { registerOnboardingTools } from './tools/onboarding-tools.js';
import { registerSandboxTools } from './tools/sandbox-tools.js';
import { registerTools } from './tools/menu-tools.js';
import { MCP_VERSION } from './version.js';

export { CraveClient, CraveApiError } from './clients/crave-client.js';
export { loadConfig, type CraveMcpConfig } from './helpers/config.js';
export { registerDiscountTools } from './tools/discount-tools.js';
export { registerBrowserAuthTools } from './tools/browser-auth-tools.js';
export { registerCapabilityTools } from './tools/capability-tools.js';
export { registerTools } from './tools/menu-tools.js';
export { registerOnboardingTools } from './tools/onboarding-tools.js';
export { registerLocationSettingsTools } from './tools/location-settings-tools.js';
export { registerMobileReleaseTools } from './tools/mobile-release-tools.js';
export { registerGoLiveTools } from './tools/go-live-tools.js';
export { registerSandboxTools } from './tools/sandbox-tools.js';
export { MCP_VERSION } from './version.js';

export function createServer(config: CraveMcpConfig = loadConfig()): McpServer {
  const server = new McpServer({ name: 'craveup', version: MCP_VERSION });
  installToolGovernance(server, config.environment);
  registerCapabilityTools(server, config);
  registerBrowserAuthTools(server, config);
  registerOnboardingTools(server, config);
  registerLocationSettingsTools(server, config);
  registerMobileReleaseTools(server);
  registerGoLiveTools(server, config);
  registerSandboxTools(server, config);
  const client = new CraveClient(config);
  registerDiscountTools(server, client);
  registerTools(server, client, config);
  return server;
}
