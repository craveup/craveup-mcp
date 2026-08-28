import { createMutationInventory } from './auth/policy-digest.js';
import type { CraveMcpConfig } from './helpers/config.js';
import { MCP_VERSION } from './version.js';

export function runtimeCapabilities(environment: CraveMcpConfig['environment']) {
  const inventory = createMutationInventory();
  return Object.freeze({
    schemaVersion: 1 as const,
    environment,
    mcpVersion: MCP_VERSION,
    cliVersion: null,
    toolPolicy: {
      version: inventory.policyVersion,
      digest: inventory.policyDigest,
      toolCount: inventory.tools.length,
    },
    structuredOperations: {
      resultEnvelope: true,
      dryRunAndApply: true,
      intentDigest: true,
      targetStateDigest: false,
    },
    projectGeneration: {
      available: false,
      requiredTemplatePlatforms: ['web', 'expo'] as const,
      registryDigest: null,
      reason:
        'Verified web and Expo releases plus an exact published CLI compatibility record are absent.',
    },
    apiCompatibility: {
      status: 'unratified' as const,
      supportedRange: null,
      reason:
        'The reviewed ecosystem compatibility manifest and API range are not published yet.',
    },
    asynchronousOperations: {
      boundedJobs: false,
      opaqueCursorPagination: false,
      reason: 'Current management endpoints do not yet expose the required job and cursor contracts.',
    },
  });
}
