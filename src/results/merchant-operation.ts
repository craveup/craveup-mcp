import { createHash } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ToolPolicy } from '../auth/tool-scopes.js';
import {
  confirmationPhrase,
  requiresConfirmation,
  supportsSafeApply,
} from '../auth/tool-scopes.js';
import type { CraveMcpConfig } from '../helpers/config.js';
import { redactMcpValue } from './redact.js';

export const merchantOperationResultSchema = z.object({
  schemaVersion: z.literal(1),
  environment: z.enum(['sandbox', 'production']),
  operation: z.string().min(1),
  mode: z.enum(['dry-run', 'apply']),
  status: z.enum(['ready', 'applied', 'blocked']),
  summary: z.string(),
  changes: z.array(
    z.object({
      resource: z.string(),
      action: z.enum(['create', 'update', 'delete', 'none']),
      reason: z.string(),
    }),
  ),
  nextActions: z.array(z.string()),
  planDigest: z.string().regex(/^[a-f0-9]{64}$/),
  data: z.unknown().optional(),
});

export type MerchantOperationResult = z.infer<typeof merchantOperationResultSchema>;

function parseOriginalResult(result: CallToolResult): unknown {
  if (result.structuredContent) return result.structuredContent;
  const firstText = result.content.find(
    (item): item is Extract<(typeof result.content)[number], { type: 'text' }> =>
      item.type === 'text',
  )?.text;
  if (firstText === undefined) return null;
  try {
    return JSON.parse(firstText) as unknown;
  } catch {
    return { text: firstText };
  }
}

function nextActionsFrom(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const record = data as Record<string, unknown>;
  if (Array.isArray(record.nextActions)) {
    return record.nextActions.filter((item): item is string => typeof item === 'string').slice(0, 20);
  }
  return typeof record.nextAction === 'string' ? [record.nextAction] : [];
}

function summaryFor(policy: ToolPolicy, data: unknown, blocked: boolean): string {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    if (typeof record.summary === 'string') return record.summary;
    if (typeof record.message === 'string') return record.message;
    if (typeof record.text === 'string') return record.text.slice(0, 500);
  }
  return blocked ? `${policy.operation} was blocked.` : `${policy.operation} completed.`;
}

function digestFor(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}

function plannedAction(operation: string): 'create' | 'update' | 'delete' | 'none' {
  if (operation.startsWith('delete_')) return 'delete';
  if (operation.startsWith('create_') || operation.startsWith('start_')) return 'create';
  return 'update';
}

export function plannedToolResult(
  environment: CraveMcpConfig['environment'],
  policy: ToolPolicy,
  planDigest: string,
  args: unknown,
): CallToolResult {
  const applySupported = supportsSafeApply(policy);
  const confirmation = requiresConfirmation(policy)
    ? `Confirm with: ${confirmationPhrase(policy)}`
    : undefined;
  const envelope: MerchantOperationResult = {
    schemaVersion: 1,
    environment,
    operation: policy.operation,
    mode: 'dry-run',
    status: applySupported ? 'ready' : 'blocked',
    summary: applySupported
      ? `${policy.operation} is ready for explicit apply.`
      : `${policy.operation} is blocked because authoritative idempotency is unverified.`,
    changes: [
      {
        resource: policy.operation,
        action: applySupported ? plannedAction(policy.operation) : 'none',
        reason: applySupported
          ? 'Requested through the versioned MCP tool contract.'
          : 'No write is allowed without durable idempotency and response-loss reconciliation.',
      },
    ],
    nextActions: [
      ...(applySupported
        ? [
            'Re-run this tool with mode=apply and the exact planDigest.',
            ...(confirmation ? [confirmation] : []),
          ]
        : [
            'Use the dedicated Business Manager or provider workflow until this operation has a durable server identity.',
          ]),
    ],
    planDigest,
    data: redactMcpValue({
      requiredScopes: policy.requiredScopes,
      risks: policy.risks,
      idempotencyStrategy: policy.idempotencyStrategy,
      arguments: args,
    }),
  };
  const validated = merchantOperationResultSchema.parse(envelope);
  return {
    isError: applySupported ? undefined : true,
    content: [{ type: 'text', text: JSON.stringify(validated, null, 2) }],
    structuredContent: validated,
  };
}

export function governedToolResult(
  environment: CraveMcpConfig['environment'],
  policy: ToolPolicy,
  result: CallToolResult,
  reviewedPlanDigest?: string,
): CallToolResult {
  const data = redactMcpValue(parseOriginalResult(result));
  const blocked = result.isError === true;
  const envelope: MerchantOperationResult = {
    schemaVersion: 1,
    environment,
    operation: policy.operation,
    mode: 'apply',
    status: blocked ? 'blocked' : 'applied',
    summary: summaryFor(policy, data, blocked),
    changes: [],
    nextActions: nextActionsFrom(data),
    planDigest: reviewedPlanDigest ?? digestFor({ environment, operation: policy.operation, data }),
    ...(data === undefined ? {} : { data }),
  };
  const validated = merchantOperationResultSchema.parse(envelope);
  return {
    isError: blocked || undefined,
    content: [{ type: 'text', text: JSON.stringify(validated, null, 2) }],
    structuredContent: validated,
  };
}

export function governedToolFailure(
  environment: CraveMcpConfig['environment'],
  policy: ToolPolicy,
  error: unknown,
  reviewedPlanDigest?: string,
): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return governedToolResult(
    environment,
    policy,
    {
      isError: true,
      content: [{ type: 'text', text: message }],
    },
    reviewedPlanDigest,
  );
}
