import { createHash } from 'node:crypto';
import { requiresConfirmation, requiresPreview, TOOL_POLICIES } from './tool-scopes.js';

export interface MutationInventoryEntry {
  readonly operation: string;
  readonly credential: string;
  readonly requiredScopes: readonly string[];
  readonly risks: readonly string[];
  readonly idempotencyStrategy: string;
  readonly previewRequired: boolean;
  readonly confirmationRequired: boolean;
}

export interface MutationInventory {
  readonly schemaVersion: 1;
  readonly policyVersion: 1;
  readonly policyDigest: string;
  readonly tools: readonly MutationInventoryEntry[];
}

function policyEntries(): MutationInventoryEntry[] {
  return Object.values(TOOL_POLICIES)
    .map((policy) => ({
      operation: policy.operation,
      credential: policy.credential,
      requiredScopes: [...policy.requiredScopes],
      risks: [...policy.risks],
      idempotencyStrategy: policy.idempotencyStrategy,
      previewRequired: requiresPreview(policy),
      confirmationRequired: requiresConfirmation(policy),
    }))
    .sort((left, right) => left.operation.localeCompare(right.operation));
}

export function createMutationInventory(): MutationInventory {
  const tools = policyEntries();
  const policyDigest = createHash('sha256')
    .update(JSON.stringify({ schemaVersion: 1, policyVersion: 1, tools }), 'utf8')
    .digest('hex');
  return Object.freeze({ schemaVersion: 1, policyVersion: 1, policyDigest, tools });
}
