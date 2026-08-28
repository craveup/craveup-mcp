import { describe, expect, it } from 'vitest';
import { TOOL_POLICIES, toolPolicyFor } from '../../src/auth/tool-scopes.js';

const EXPECTED_TOOLS = [
  'cancel_crave_auth',
  'check_mobile_release_readiness',
  'check_storefront_readiness',
  'complete_crave_auth',
  'connect_project',
  'create_location',
  'create_order_discount',
  'create_organization',
  'delete_location',
  'delete_product',
  'get_mcp_capabilities',
  'get_integration_guide',
  'get_location_orders',
  'get_location_settings',
  'get_mobile_release_status',
  'get_onboarding_flow',
  'get_onboarding_status',
  'get_product',
  'import_menu',
  'list_customers',
  'list_discounts',
  'list_locations',
  'list_menus',
  'list_subscription_plans',
  'open_location_for_orders',
  'seed_sandbox_analytics',
  'set_fulfillment_methods',
  'set_location_address',
  'set_menu_active',
  'set_product_availability',
  'set_scheduled_orders_enabled',
  'set_takeout_enabled',
  'start_crave_auth',
  'start_mobile_release',
  'start_subscription_checkout',
  'update_product',
  'update_store_hours',
  'whoami',
] as const;

describe('MCP tool policy registry', () => {
  it('classifies every registered tool exactly once', () => {
    expect(Object.keys(TOOL_POLICIES).sort()).toEqual([...EXPECTED_TOOLS].sort());
    for (const name of EXPECTED_TOOLS) {
      expect(toolPolicyFor(name)).toMatchObject({ schemaVersion: 1, operation: name });
    }
  });

  it('requires canonical API scopes for private merchant tools', () => {
    expect(toolPolicyFor('import_menu')).toMatchObject({
      credential: 'api-key',
      requiredScopes: ['catalog:write'],
    });
    expect(toolPolicyFor('list_customers')).toMatchObject({
      credential: 'session',
      requiredScopes: ['customers:read'],
    });
    expect(toolPolicyFor('get_location_orders')).toMatchObject({
      requiredScopes: ['orders:read'],
    });
  });

  it('marks destructive, paid, release, and multi-write operations for review', () => {
    expect(toolPolicyFor('delete_location').risks).toContain('destructive');
    expect(toolPolicyFor('start_subscription_checkout').risks).toContain('paid');
    expect(toolPolicyFor('start_mobile_release').risks).toEqual(
      expect.arrayContaining(['paid', 'release', 'long-running']),
    );
    expect(toolPolicyFor('open_location_for_orders').risks).toEqual(
      expect.arrayContaining(['review-required', 'multi-write']),
    );
  });
});
