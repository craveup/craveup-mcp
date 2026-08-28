export const MCP_POLICY_VERSION = 1 as const;

export type CraveApiKeyScope =
  | 'merchant:read'
  | 'merchant:write'
  | 'catalog:read'
  | 'catalog:write'
  | 'orders:read'
  | 'orders:write'
  | 'customers:read'
  | 'customers:write'
  | 'integrations:read'
  | 'integrations:write';

export type ToolCredential = 'public' | 'session' | 'api-key' | 'local' | 'external-provider';
export type ToolRisk =
  | 'read-only'
  | 'safe-immediate'
  | 'review-required'
  | 'destructive'
  | 'paid'
  | 'release'
  | 'long-running'
  | 'multi-write';
export type ToolIdempotencyStrategy =
  | 'not-applicable'
  | 'local-convergent'
  | 'state-convergent'
  | 'server-upsert'
  | 'read-before-write'
  | 'unverified';

export interface ToolPolicy {
  readonly schemaVersion: typeof MCP_POLICY_VERSION;
  readonly operation: string;
  readonly credential: ToolCredential;
  readonly requiredScopes: readonly CraveApiKeyScope[];
  readonly risks: readonly ToolRisk[];
  readonly idempotencyStrategy: ToolIdempotencyStrategy;
}

type PolicyInput = Omit<ToolPolicy, 'schemaVersion' | 'operation'>;

const policy = <Name extends string>(operation: Name, input: PolicyInput) =>
  Object.freeze({ schemaVersion: MCP_POLICY_VERSION, operation, ...input });

const publicRead = (operation: string) =>
  policy(operation, {
    credential: 'public',
    requiredScopes: [],
    risks: ['read-only'],
    idempotencyStrategy: 'not-applicable',
  });
const sessionRead = (operation: string, ...requiredScopes: CraveApiKeyScope[]) =>
  policy(operation, {
    credential: 'session',
    requiredScopes,
    risks: ['read-only'],
    idempotencyStrategy: 'not-applicable',
  });
const apiRead = (operation: string, ...requiredScopes: CraveApiKeyScope[]) =>
  policy(operation, {
    credential: 'api-key',
    requiredScopes,
    risks: ['read-only'],
    idempotencyStrategy: 'not-applicable',
  });

export const TOOL_POLICIES = Object.freeze({
  cancel_crave_auth: policy('cancel_crave_auth', {
    credential: 'local',
    requiredScopes: [],
    risks: ['safe-immediate'],
    idempotencyStrategy: 'local-convergent',
  }),
  check_mobile_release_readiness: policy('check_mobile_release_readiness', {
    credential: 'local',
    requiredScopes: [],
    risks: ['read-only'],
    idempotencyStrategy: 'not-applicable',
  }),
  check_storefront_readiness: apiRead('check_storefront_readiness', 'integrations:read'),
  complete_crave_auth: policy('complete_crave_auth', {
    credential: 'local',
    requiredScopes: [],
    risks: ['safe-immediate'],
    idempotencyStrategy: 'local-convergent',
  }),
  connect_project: policy('connect_project', {
    credential: 'local',
    requiredScopes: [],
    risks: ['review-required', 'multi-write'],
    idempotencyStrategy: 'local-convergent',
  }),
  create_location: policy('create_location', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'multi-write'],
    idempotencyStrategy: 'unverified',
  }),
  create_order_discount: policy('create_order_discount', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'read-before-write',
  }),
  create_organization: policy('create_organization', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'multi-write'],
    idempotencyStrategy: 'unverified',
  }),
  delete_location: policy('delete_location', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'destructive'],
    idempotencyStrategy: 'state-convergent',
  }),
  delete_product: policy('delete_product', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required', 'destructive'],
    idempotencyStrategy: 'state-convergent',
  }),
  get_mcp_capabilities: publicRead('get_mcp_capabilities'),
  get_integration_guide: publicRead('get_integration_guide'),
  get_location_orders: sessionRead('get_location_orders', 'orders:read'),
  get_location_settings: sessionRead('get_location_settings', 'merchant:read'),
  get_mobile_release_status: policy('get_mobile_release_status', {
    credential: 'external-provider',
    requiredScopes: [],
    risks: ['read-only'],
    idempotencyStrategy: 'not-applicable',
  }),
  get_onboarding_flow: publicRead('get_onboarding_flow'),
  get_onboarding_status: sessionRead('get_onboarding_status', 'merchant:read'),
  get_product: apiRead('get_product', 'catalog:read'),
  import_menu: policy('import_menu', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required', 'long-running', 'multi-write'],
    idempotencyStrategy: 'server-upsert',
  }),
  list_customers: sessionRead('list_customers', 'customers:read'),
  list_discounts: apiRead('list_discounts', 'catalog:read'),
  list_locations: sessionRead('list_locations', 'merchant:read'),
  list_menus: publicRead('list_menus'),
  list_subscription_plans: sessionRead('list_subscription_plans', 'merchant:read'),
  open_location_for_orders: policy('open_location_for_orders', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'multi-write'],
    idempotencyStrategy: 'state-convergent',
  }),
  seed_sandbox_analytics: policy('seed_sandbox_analytics', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'long-running', 'multi-write'],
    idempotencyStrategy: 'server-upsert',
  }),
  set_fulfillment_methods: policy('set_fulfillment_methods', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  set_location_address: policy('set_location_address', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  set_menu_active: policy('set_menu_active', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  set_product_availability: policy('set_product_availability', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  set_scheduled_orders_enabled: policy('set_scheduled_orders_enabled', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  set_takeout_enabled: policy('set_takeout_enabled', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  start_crave_auth: policy('start_crave_auth', {
    credential: 'local',
    requiredScopes: [],
    risks: ['safe-immediate'],
    idempotencyStrategy: 'local-convergent',
  }),
  start_mobile_release: policy('start_mobile_release', {
    credential: 'external-provider',
    requiredScopes: [],
    risks: ['review-required', 'paid', 'release', 'long-running'],
    idempotencyStrategy: 'unverified',
  }),
  start_subscription_checkout: policy('start_subscription_checkout', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required', 'paid'],
    idempotencyStrategy: 'unverified',
  }),
  update_product: policy('update_product', {
    credential: 'api-key',
    requiredScopes: ['catalog:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  update_store_hours: policy('update_store_hours', {
    credential: 'session',
    requiredScopes: ['merchant:write'],
    risks: ['review-required'],
    idempotencyStrategy: 'state-convergent',
  }),
  whoami: sessionRead('whoami', 'merchant:read'),
} satisfies Record<string, ToolPolicy>);

export type RegisteredToolName = keyof typeof TOOL_POLICIES;

export function toolPolicyFor(name: string): ToolPolicy {
  const found = (TOOL_POLICIES as Record<string, ToolPolicy>)[name];
  if (!found) {
    throw new Error(`MCP tool ${name} has no versioned scope/risk policy.`);
  }
  return found;
}

export function requiresPreview(policy: ToolPolicy): boolean {
  return policy.risks.some((risk) =>
    ['review-required', 'destructive', 'paid', 'release', 'long-running', 'multi-write'].includes(
      risk,
    ),
  );
}

export function requiresConfirmation(policy: ToolPolicy): boolean {
  return policy.risks.some((risk) => ['destructive', 'paid', 'release'].includes(risk));
}

export function supportsSafeApply(policy: ToolPolicy): boolean {
  return policy.idempotencyStrategy !== 'unverified';
}

export function confirmationPhrase(policy: ToolPolicy): string {
  return `APPLY ${policy.operation.toUpperCase()}`;
}
