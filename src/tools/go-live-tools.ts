import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CraveAdminClient } from '../clients/admin-client.js';
import { resolveLocationId } from '../handlers/location-settings.js';
import { encodeApiPathSegment } from '../helpers/api-path.js';
import type { CraveMcpConfig } from '../helpers/config.js';
import { resolveAccessToken } from '../helpers/session.js';
import { contactFreeCustomerProjection } from '../results/redact.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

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

const run = async (
  environment: CraveMcpConfig['environment'],
  fn: () => Promise<unknown>,
): Promise<ToolResult> => {
  try {
    const payload = await fn();
    return ok(
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { environment, ...payload }
        : { environment, data: payload },
    );
  } catch (error) {
    return fail(error);
  }
};

async function adminClient(config: CraveMcpConfig): Promise<CraveAdminClient> {
  const token = await resolveAccessToken();
  return new CraveAdminClient(config.adminBaseUrl, token);
}

interface OnboardingStepsResponse {
  steps: {
    id: string;
    isCompleted: boolean;
    required?: boolean;
    /** Business-information only: outstanding Stripe KYC items, human-readable. */
    outstandingRequirements?: string[];
  }[];
  allStepsCompleted: boolean;
}

const STEP_ACTIONS: Record<string, string> = {
  subscription:
    'Use list_subscription_plans + start_subscription_checkout; the user completes payment in the browser.',
  'business-information':
    'Run `craveup integrations add stripe` (Stripe-hosted KYC) — never collect banking details in chat.',
  address:
    'Use set_location_address (the server geocodes when lat/lng are omitted).',
  hours:
    'Use update_store_hours (preset always_open or a custom 7-day schedule).',
  menu: 'Use import_menu with at least one category and product.',
  fulfillment: 'Use set_fulfillment_methods (hours must be set first).',
};

function requireProductionCommercialSetup(config: CraveMcpConfig): void {
  if (config.environment === 'sandbox') {
    throw new Error(
      'Subscriptions and merchant Stripe onboarding are not required in sandbox. ' +
        'Exercise menu, fulfillment, and cart flows there. Ordinary Stripe payment admission is ' +
        'cutover locked with STRIPE_DIRECT_CHARGE_CUTOVER_INCOMPLETE in both environments; do not retry or bypass it.',
    );
  }
}

const fulfillmentMethodSchema = z.enum([
  'takeout',
  'table_side',
  'delivery',
  'room_service',
]);

const countrySchema = z.enum([
  'United States',
  'United Arab Emirates',
  'Australia',
  'United Kingdom',
]);

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine((timezone) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone });
      return true;
    } catch {
      return false;
    }
  }, 'Timezone must be a valid IANA timezone');

export function registerGoLiveTools(
  server: McpServer,
  config: CraveMcpConfig,
): void {
  server.registerTool(
    'get_onboarding_status',
    {
      title: 'Read go-live onboarding status',
      description:
        'Fetch the 6 dashboard go-live steps (subscription, business information, address, hours, ' +
        'menu, ordering methods) with completion state and the suggested next action for each ' +
        'pending required step. Sandbox marks subscription and Stripe Connect as not required. ' +
        'In production, the business-information step lists the outstanding Stripe KYC items ' +
        '(outstandingRequirements) — tell the user what Stripe still needs, then hand them the ' +
        'Stripe-hosted link. Completing all six marks the merchant onboarded. Requires craveup login.',
      inputSchema: {},
    },
    async () =>
      run(config.environment, async () => {
        const admin = await adminClient(config);
        const status = await admin.request<OnboardingStepsResponse>(
          '/api/v1/onboarding-steps',
        );
        return {
          allStepsCompleted: status.allStepsCompleted,
          steps: status.steps.map((step) => ({
            ...step,
            nextAction:
              step.isCompleted || step.required === false
                ? undefined
                : STEP_ACTIONS[step.id],
          })),
        };
      }),
  );

  server.registerTool(
    'create_location',
    {
      title: 'Create a new location',
      description:
        'Create an additional location under the authenticated merchant (multi-location setup). ' +
        'POSTs { restaurantDisplayName } to /api/v1/locations (Clerk session required), then ' +
        'optionally PATCHes /address (pass lat/lng to skip geocoding). Returns the Crave location ' +
        'id — follow with update_store_hours, import_menu, set_menu_active, set_fulfillment_methods. ' +
        'Requires craveup login. After rebuilding @craveup/mcp, restart the Cursor MCP server.',
      inputSchema: {
        name: z.string().min(1).max(30).describe('Display name (max 30 chars)'),
        address: z
          .object({
            street: z.string().min(1),
            streetOptional: z.string().optional().describe('Suite / unit'),
            city: z.string().min(1),
            state: z.string().min(1).describe('State, region, or emirate'),
            zipCode: z.string().min(1),
            country: countrySchema,
            timezone: timezoneSchema.describe(
              'Explicit IANA timezone for this physical location, for example America/Los_Angeles',
            ),
            lat: z.number().min(-90).max(90).optional(),
            lng: z.number().min(-180).max(180).optional(),
          })
          .optional(),
      },
    },
    async ({ name, address }) =>
      run(config.environment, async () => {
        const admin = await adminClient(config);
        const { location } = await admin.request<{
          message: string;
          location: {
            id: string;
            restaurantDisplayName: string;
            restaurantSlug: string;
            timezone: string | null;
            address: string;
          };
        }>('/api/v1/locations', {
          method: 'POST',
          body: { restaurantDisplayName: name },
        });

        // The create endpoint stores the address verbatim without coordinates;
        // the address PATCH geocodes (or takes lat/lng) and fixes the timezone.
        let addressData: unknown;
        if (address) {
          const result = await admin.request<{
            message: string;
            addressData: unknown;
          }>(`/api/v1/locations/${encodeApiPathSegment(location.id)}/address`, {
            method: 'PATCH',
            body: address,
          });
          addressData = result.addressData;
        }

        return {
          id: location.id,
          name: location.restaurantDisplayName,
          slug: location.restaurantSlug,
          timezone: location.timezone,
          addressData,
        };
      }),
  );

  server.registerTool(
    'delete_location',
    {
      title: 'Archive (soft-delete) a location',
      description:
        'Soft-deletes a location: sets archivedAt, frees the slug, removes it from the merchant ' +
        'location list and Clerk org metadata. Order/menu rows remain for audit. Use to remove ' +
        'unused duplicates. Requires craveup login.',
      inputSchema: {
        locationId: z.string().min(1).describe('Crave location id to archive'),
      },
    },
    async ({ locationId }) =>
      run(config.environment, async () => {
        const admin = await adminClient(config);
        return admin.request<{
          id: string;
          name: string;
          archivedAt: string;
          message: string;
        }>(`/api/v1/locations/${encodeApiPathSegment(locationId)}`, { method: 'DELETE' });
      }),
  );

  server.registerTool(
    'list_locations',
    {
      title: 'List merchant locations',
      description:
        'List locations for the authenticated merchant (dashboard locations-stats). Use to verify ' +
        'multi-location setup without opening the browser. Requires craveup login.',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Default 50'),
      },
    },
    async ({ limit }) =>
      run(config.environment, async () => {
        const admin = await adminClient(config);
        const q = new URLSearchParams({ limit: String(limit ?? 50) });
        return admin.request(`/api/v1/locations-stats?${q}`);
      }),
  );

  server.registerTool(
    'get_location_orders',
    {
      title: 'List active orders at a location',
      description:
        'Fetch active (new) orders for a location — same data as the Orders Manager. ' +
        'Requires craveup login.',
      inputSchema: {
        locationId: z
          .string()
          .optional()
          .describe('Omit to use CRAVEUP_LOCATION_ID'),
      },
    },
    async ({ locationId }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        return admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/active-orders`);
      }),
  );

  server.registerTool(
    'list_customers',
    {
      title: 'List customers at a location',
      description:
        'Fetch the dashboard Customers page for a location (grouped by Crave customerId). ' +
        'Guest checkouts with email now create a customerId. Requires craveup login.',
      inputSchema: {
        locationId: z
          .string()
          .optional()
          .describe('Omit to use CRAVEUP_LOCATION_ID'),
        page: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ locationId, page, limit }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const q = new URLSearchParams({
          page: String(page ?? 1),
          limit: String(limit ?? 20),
        });
        const customers = await admin.request(
          `/api/v1/locations/${encodeApiPathSegment(id)}/customers?${q}`,
        );
        return contactFreeCustomerProjection(customers);
      }),
  );

  server.registerTool(
    'set_location_address',
    {
      title: 'Set location street address',
      description:
        'Update a location address (shown on the storefront and used for delivery/pickup). ' +
        'Omit lat/lng — the server geocodes the address. Requires craveup login.',
      inputSchema: {
        locationId: z
          .string()
          .optional()
          .describe('Omit to use CRAVEUP_LOCATION_ID'),
        street: z.string().min(1),
        streetOptional: z.string().optional().describe('Suite / unit'),
        city: z.string().min(1),
        state: z.string().min(1).describe('State, region, or emirate'),
        zipCode: z.string().min(1),
        country: countrySchema,
        timezone: timezoneSchema.describe(
          'Explicit IANA timezone for this physical location, for example America/Los_Angeles',
        ),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      },
    },
    async ({ locationId, ...address }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const result = await admin.request<{
          message: string;
          addressData: unknown;
        }>(`/api/v1/locations/${encodeApiPathSegment(id)}/address`, {
          method: 'PATCH',
          body: address,
        });
        return {
          locationId: id,
          message: result.message,
          addressData: result.addressData,
        };
      }),
  );

  server.registerTool(
    'set_fulfillment_methods',
    {
      title: 'Set ordering methods',
      description:
        'Choose how customers order: takeout (pickup), table_side, delivery, room_service. ' +
        'At least one is required to accept orders; store hours must be set first. ' +
        'Requires craveup login.',
      inputSchema: {
        locationId: z
          .string()
          .optional()
          .describe('Omit to use CRAVEUP_LOCATION_ID'),
        fulfillmentMethods: z
          .array(fulfillmentMethodSchema)
          .min(1)
          .describe('Enables the listed methods and disables the rest'),
      },
    },
    async ({ locationId, fulfillmentMethods }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/fulfillment-methods`, {
          method: 'PATCH',
          body: { fulfillmentMethods },
        });
        return {
          locationId: id,
          fulfillmentMethods,
          message: 'Ordering methods updated successfully',
        };
      }),
  );

  server.registerTool(
    'list_subscription_plans',
    {
      title: 'List Crave Up subscription plans',
      description:
        'List available subscription plans (name, price, billing interval, trial). Use the priceId ' +
        'with start_subscription_checkout. Production only; sandbox development does not require ' +
        'a subscription. Requires craveup login.',
      inputSchema: {},
    },
    async () =>
      run(config.environment, async () => {
        requireProductionCommercialSetup(config);
        const admin = await adminClient(config);
        return admin.request<{ plans: unknown[] }>(
          '/api/v1/stripe/subscription-plans',
        );
      }),
  );

  server.registerTool(
    'start_subscription_checkout',
    {
      title: 'Start subscription checkout',
      description:
        'Create a Stripe Checkout URL for the chosen plan. Give the URL to the user to open in a ' +
        'browser — card entry cannot be automated. After payment, poll get_onboarding_status until ' +
        'the subscription step completes (webhook latency of a few seconds). Production only; ' +
        'sandbox development does not require a subscription. Requires craveup login.',
      inputSchema: {
        priceId: z.string().min(1).describe('From list_subscription_plans'),
        returnUrl: z
          .string()
          .url()
          .optional()
          .describe(
            'Where Stripe redirects after checkout; defaults to the dashboard',
          ),
      },
    },
    async ({ priceId, returnUrl }) =>
      run(config.environment, async () => {
        requireProductionCommercialSetup(config);
        const admin = await adminClient(config);
        const { url } = await admin.request<{ url: string }>(
          '/api/v1/stripe/subscription-checkout',
          {
            method: 'POST',
            body: { priceId, returnUrl },
          },
        );
        return {
          url,
          instructions:
            'Open this URL in a browser to complete payment, then re-check get_onboarding_status.',
        };
      }),
  );
}
