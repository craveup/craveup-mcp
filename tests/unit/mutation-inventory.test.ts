import inventory from '../../docs/mutation-inventory.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { createMutationInventory } from '../../src/auth/policy-digest.js';

describe('generated MCP mutation inventory', () => {
  it('matches the exact runtime policy registry', () => {
    expect(inventory).toEqual(createMutationInventory());
  });

  it('records preview, confirmation, scopes, and idempotency for every tool', () => {
    expect(inventory.tools).not.toHaveLength(0);
    for (const tool of inventory.tools) {
      expect(tool.operation).not.toBe('');
      expect(tool.idempotencyStrategy).not.toBe('');
      expect(Array.isArray(tool.requiredScopes)).toBe(true);
      expect(Array.isArray(tool.risks)).toBe(true);
      if (tool.risks.includes('read-only')) {
        expect(tool.idempotencyStrategy).toBe('not-applicable');
        expect(tool.previewRequired).toBe(false);
      }
      if (tool.confirmationRequired) expect(tool.previewRequired).toBe(true);
    }
  });
});
