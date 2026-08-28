import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  confirmationPhrase,
  requiresConfirmation,
  requiresPreview,
  supportsSafeApply,
  toolPolicyFor,
  type ToolPolicy,
} from './auth/tool-scopes.js';
import type { CraveMcpConfig } from './helpers/config.js';
import {
  governedToolFailure,
  governedToolResult,
  merchantOperationResultSchema,
  plannedToolResult,
} from './results/merchant-operation.js';

type RegisterTool = McpServer['registerTool'];

const governanceInput = {
  mode: z
    .enum(['dry-run', 'apply'])
    .default('dry-run')
    .describe('Preview by default. Apply requires the exact returned planDigest.'),
  planDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional()
    .describe('Exact digest returned by a dry-run of the same arguments.'),
  confirmationToken: z
    .string()
    .optional()
    .describe('Required exact phrase for destructive, paid, or release operations.'),
};

function withGovernanceInput(inputSchema: unknown): unknown {
  if (inputSchema instanceof z.ZodObject) return inputSchema.extend(governanceInput);
  if (inputSchema && typeof inputSchema === 'object' && !Array.isArray(inputSchema)) {
    return { ...(inputSchema as Record<string, unknown>), ...governanceInput };
  }
  throw new Error('Review-required MCP tools must use an object input schema.');
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

function digestForPlan(
  environment: CraveMcpConfig['environment'],
  policy: ToolPolicy,
  args: unknown,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify(
        canonicalize({
          schemaVersion: 1,
          policyVersion: policy.schemaVersion,
          environment,
          operation: policy.operation,
          credential: policy.credential,
          requiredScopes: policy.requiredScopes,
          risks: policy.risks,
          idempotencyStrategy: policy.idempotencyStrategy,
          args,
        }),
      ),
      'utf8',
    )
    .digest('hex');
}

function businessArguments(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const governanceKeys = new Set(['mode', 'planDigest', 'confirmationToken']);
  return Object.fromEntries(
    Object.entries(input as Record<string, unknown>).filter(
      ([key]) => !governanceKeys.has(key),
    ),
  );
}

function hasVerifiedIdempotency(policy: ToolPolicy): boolean {
  return ['not-applicable', 'local-convergent', 'state-convergent', 'server-upsert'].includes(
    policy.idempotencyStrategy,
  );
}

/**
 * Decorates the single MCP transport registration boundary. Tool handlers stay
 * focused on domain behavior while this layer guarantees policy metadata,
 * output validation, recursive redaction, and matching text/structured output.
 */
export function installToolGovernance(
  server: McpServer,
  environment: CraveMcpConfig['environment'],
): void {
  const registerTool = server.registerTool.bind(server) as (...args: unknown[]) => unknown;

  server.registerTool = ((name: string, config: Record<string, unknown>, callback: unknown) => {
    const policy = toolPolicyFor(name);
    if (typeof callback !== 'function') {
      throw new Error(`MCP tool ${name} must register a callable handler.`);
    }

    const previewRequired = requiresPreview(policy);
    return registerTool(
      name,
      {
        ...config,
        ...(previewRequired ? { inputSchema: withGovernanceInput(config.inputSchema) } : {}),
        outputSchema: merchantOperationResultSchema,
        annotations: {
          ...(typeof config.annotations === 'object' ? config.annotations : {}),
          readOnlyHint: policy.risks.includes('read-only'),
          destructiveHint: policy.risks.includes('destructive'),
          idempotentHint: hasVerifiedIdempotency(policy),
          openWorldHint:
            policy.credential === 'api-key' ||
            policy.credential === 'session' ||
            policy.credential === 'external-provider',
        },
        _meta: {
          ...(typeof config._meta === 'object' ? config._meta : {}),
          'craveup/policyVersion': policy.schemaVersion,
          'craveup/operation': policy.operation,
          'craveup/credential': policy.credential,
          'craveup/requiredScopes': [...policy.requiredScopes],
          'craveup/risks': [...policy.risks],
          'craveup/idempotencyStrategy': policy.idempotencyStrategy,
        },
      },
      async (...handlerArgs: unknown[]) => {
        let reviewedPlanDigest: string | undefined;
        try {
          if (previewRequired) {
            const input = handlerArgs[0] as Record<string, unknown>;
            const args = businessArguments(input);
            const expectedDigest = digestForPlan(environment, policy, args);
            if (input.mode !== 'apply') {
              return plannedToolResult(environment, policy, expectedDigest, args);
            }
            if (!supportsSafeApply(policy)) {
              throw new Error(
                `${policy.operation} cannot apply through MCP until its authoritative service ` +
                  'provides durable idempotency and response-loss reconciliation.',
              );
            }
            if (input.planDigest !== expectedDigest) {
              throw new Error(
                'The plan digest is missing or stale. Run a fresh dry-run with the exact arguments.',
              );
            }
            reviewedPlanDigest = expectedDigest;
            if (
              requiresConfirmation(policy) &&
              input.confirmationToken !== confirmationPhrase(policy)
            ) {
              throw new Error(
                `This operation requires confirmationToken=${confirmationPhrase(policy)}.`,
              );
            }
            handlerArgs[0] = args;
          }
          const result = (await callback(...handlerArgs)) as CallToolResult;
          return governedToolResult(environment, policy, result, reviewedPlanDigest);
        } catch (error) {
          return governedToolFailure(environment, policy, error, reviewedPlanDigest);
        }
      },
    );
  }) as RegisterTool;
}
