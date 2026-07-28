/**
 * Full MCP round-trip tests: a real MCP client talks to the real server over
 * an in-memory transport; only the Crave HTTP API (global fetch) is mocked.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../../src/index.js';
import type { CraveMcpConfig } from '../../src/helpers/config.js';

const config: CraveMcpConfig = {
  environment: 'sandbox',
  apiKey: 'crv_test_key',
  baseUrl: 'https://api.example.com',
  adminBaseUrl: 'https://admin.example.com',
  dashboardBaseUrl: 'https://sandbox.dashboard.craveup.com',
  oauthIssuer: 'https://refined-mosquito-31.clerk.accounts.dev',
  expectedApiKeyPrefix: 'crv_test_',
  defaultLocationId: 'loc-default',
};

let client: Client;
let fetchMock: ReturnType<typeof vi.fn>;

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(async () => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('CRAVEUP_OAUTH_ISSUER', 'https://test-no-session.invalid');
  vi.stubEnv('CRAVEUP_DISABLE_CLI_SESSION', 'true');
  vi.stubEnv('CRAVEUP_ENVIRONMENT', 'sandbox');

  const server = createServer(config);
  client = new Client({ name: 'test-client', version: '0.0.1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const textOf = (result: any): string => result.content[0].text;

describe('tool registry', () => {
  it('exposes the documented tool surface', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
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
    ]);
  });
});

describe('browser authentication tools', () => {
  it('returns an OAuth URL for an agent to open and supports cancellation', async () => {
    try {
      const started = await client.callTool({
        name: 'start_crave_auth',
        arguments: {},
      });
      expect(started.isError).toBeFalsy();

      const payload = JSON.parse(textOf(started));
      const authorizationUrl = new URL(payload.authorizationUrl);
      expect(authorizationUrl.hostname).toBe('clerk.craveup.com');
      expect(authorizationUrl.pathname).toBe('/oauth/authorize');
      expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
      expect(payload.nextTool).toBe('complete_crave_auth');
    } finally {
      const canceled = await client.callTool({
        name: 'cancel_crave_auth',
        arguments: {},
      });
      expect(JSON.parse(textOf(canceled)).canceled).toBe(true);
    }
  });

  it('explains the required start step when completion has no pending login', async () => {
    const result = await client.callTool({
      name: 'complete_crave_auth',
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('start_crave_auth');
  });
});

describe('discount tools', () => {
  it('lists discounts for an authorized location', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, [{ id: 'discount-1', code: 'SAMPLE10' }]));

    const result = await client.callTool({
      name: 'list_discounts',
      arguments: { locationId: 'loc-1' },
    });

    expect(result.isError).toBeFalsy();
    expect(fetchMock.mock.calls[0]![0]).toBe('https://api.example.com/api/v1/locations/loc-1/discounts');
    expect(fetchMock.mock.calls[0]![1].headers['X-API-Key']).toBe('crv_test_key');
  });

  it('creates an order discount and avoids duplicate codes', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, []))
      .mockResolvedValueOnce(jsonResponse(200, { id: 'discount-1', code: 'SAMPLE10' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'discount-1', code: 'SAMPLE10' }]));

    const args = {
      locationId: 'loc-1',
      code: 'sample10',
      description: '[Sample] Ten percent off',
      isFixed: false,
      amount: '10',
      startDate: '2026-07-20',
      expireDate: '2026-12-31',
    };
    const created = await client.callTool({
      name: 'create_order_discount',
      arguments: args,
    });
    const duplicate = await client.callTool({
      name: 'create_order_discount',
      arguments: args,
    });

    expect(JSON.parse(textOf(created)).created).toBe(true);
    expect(JSON.parse(textOf(duplicate)).created).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toMatchObject({
      code: 'SAMPLE10',
      scope: 'order',
      categories: [],
      products: [],
      oncePerOrder: true,
      minPurchaseAmount: null,
      minItemsQuantity: null,
    });
  });
});

describe('mobile release tools', () => {
  const appId = '11111111-1111-4111-8111-111111111111';
  const workflowRunId = '22222222-2222-4222-8222-222222222222';

  it('requires a scoped Expo token before dispatching paid work', async () => {
    vi.stubEnv('EXPO_TOKEN', '');
    const result = await client.callTool({
      name: 'start_mobile_release',
      arguments: {
        appId,
        gitRef: 'main',
        target: 'ios-testflight',
        confirmation: 'START INTERNAL MOBILE RELEASE',
      },
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('EXPO_TOKEN is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects Android dispatch because the remote workflow cannot pin the Play track', async () => {
    vi.stubEnv('EXPO_TOKEN', 'expo-robot-token');
    const result = await client.callTool({
      name: 'start_mobile_release',
      arguments: {
        appId,
        gitRef: 'main',
        target: 'android-internal',
        confirmation: 'START INTERNAL MOBILE RELEASE',
      },
    });

    expect(result.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('dispatches only the fixed internal TestFlight workflow', async () => {
    vi.stubEnv('EXPO_TOKEN', 'expo-robot-token');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        data: { id: workflowRunId, url: 'https://expo.dev/workflows/run' },
      }),
    );

    const result = await client.callTool({
      name: 'start_mobile_release',
      arguments: {
        appId,
        gitRef: 'release/1.0',
        target: 'ios-testflight',
        changelog: 'Verify checkout',
        confirmation: 'START INTERNAL MOBILE RELEASE',
      },
    });

    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.expo.dev/v2/workflows/dispatch');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer expo-robot-token');
    expect(JSON.parse(init.body)).toEqual({
      appId,
      gitRef: 'release/1.0',
      fileName: 'craveup-testflight.yml',
      inputs: { changelog: 'Verify checkout' },
    });
    const payload = JSON.parse(textOf(result));
    expect(payload.publicRelease).toBe(false);
  });

  it('reads workflow status without exposing the Expo token', async () => {
    vi.stubEnv('EXPO_TOKEN', 'expo-robot-token');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        data: { id: workflowRunId, status: 'in-progress', jobs: [] },
      }),
    );

    const result = await client.callTool({
      name: 'get_mobile_release_status',
      arguments: { workflowRunId },
    });

    expect(result.isError).toBeFalsy();
    expect(fetchMock.mock.calls[0]![0]).toBe(`https://api.expo.dev/v2/workflows/runs/${workflowRunId}`);
    expect(textOf(result)).not.toContain('expo-robot-token');
  });
});

describe('sandbox tools', () => {
  it('refuses the analytics seed in production mode', async () => {
    vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'test-admin-token');
    config.environment = 'production';

    try {
      const result = await client.callTool({
        name: 'seed_sandbox_analytics',
        arguments: {
          locationId: 'loc-dev',
          confirmationSlug: 'alvins-test-hospitality-group',
        },
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('CRAVEUP_ENVIRONMENT=sandbox');
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      config.environment = 'sandbox';
    }
  });

  it('POSTs the analytics seed through the sandbox admin API', async () => {
    vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'test-admin-token');
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { organization: "Alvin's Test Hospitality Group" }));

    const result = await client.callTool({
      name: 'seed_sandbox_analytics',
      arguments: {
        locationId: 'loc-dev',
        confirmationSlug: 'alvins-test-hospitality-group',
      },
    });

    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://admin.example.com/api/v1/locations/loc-dev/analytics/demo-seed');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-admin-token');
    expect(JSON.parse(init.body)).toEqual({
      confirmationSlug: 'alvins-test-hospitality-group',
    });
  });
});

describe('import_menu', () => {
  const args = {
    categories: [
      {
        name: 'Teriyaki',
        products: [
          {
            name: 'Chicken Teriyaki',
            price: '8.99',
            imageUrls: ['https://example.com/a.jpg'],
          },
        ],
      },
    ],
  };

  it('POSTs the payload to the menu-import endpoint with the default location', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true, counts: { products: 1 } }));

    const result = await client.callTool({
      name: 'import_menu',
      arguments: args,
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/api/v1/locations/loc-default/menu-import');
    expect(init.method).toBe('POST');
    expect(init.headers['X-API-Key']).toBe('crv_test_key');

    const body = JSON.parse(init.body);
    expect(body.categories[0].name).toBe('Teriyaki');
    expect(body.categories[0].products[0].price).toBe('8.99');
    expect(body.menu.name).toBe('Main Menu'); // schema default applied
    expect(body.menu.isActive).toBe(true); // forced active for storefront
    expect(body.locationId).toBeUndefined(); // stays in the path, not the body

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result)).success).toBe(true);
  });

  it('set_menu_active PATCHes the menu-editor active endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true, menuId: 'menu-1', isActive: true }));

    const result = await client.callTool({
      name: 'set_menu_active',
      arguments: { locationId: 'loc-1', menuId: 'menu-1', isActive: true },
    });

    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/api/v1/locations/loc-1/menu-editor/menus/menu-1/active');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ isActive: true });
  });

  it('uses an explicit locationId over the default', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
    await client.callTool({
      name: 'import_menu',
      arguments: { ...args, locationId: 'loc-explicit' },
    });
    expect(fetchMock.mock.calls[0]![0]).toBe('https://api.example.com/api/v1/locations/loc-explicit/menu-import');
  });

  it('rejects an invalid price before any request is made', async () => {
    const result = await client.callTool({
      name: 'import_menu',
      arguments: {
        categories: [{ name: 'X', products: [{ name: 'Y', price: 'cheap' }] }],
      },
    });
    expect(result.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces API errors as tool errors', async () => {
    fetchMock.mockResolvedValue(jsonResponse(403, { success: false, message: 'No access to location' }));
    const result = await client.callTool({
      name: 'import_menu',
      arguments: args,
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('No access to location');
  });
});

describe('list_menus', () => {
  it('GETs the storefront menus endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { menus: [] }));
    await client.callTool({ name: 'list_menus', arguments: {} });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.example.com/api/v1/locations/loc-default/menus?menuOnly=true',
    );
    expect(fetchMock.mock.calls[0]![1].method).toBe('GET');
  });
});

describe('update_product', () => {
  it('merges partial updates over the current product and PUTs multipart', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          id: 'prod1',
          name: 'Chicken Teriyaki',
          description: 'Old description',
          price: '8.99',
          availability: 'available',
          images: ['https://cdn.example.com/1.jpg'],
          modifierIds: ['mod1'],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { id: 'prod1', price: '9.99' }));

    const result = await client.callTool({
      name: 'update_product',
      arguments: { productId: 'prod1', price: '9.99' },
    });
    expect(result.isError).toBeFalsy();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [getUrl] = fetchMock.mock.calls[0]!;
    expect(getUrl).toBe('https://api.example.com/api/v1/locations/loc-default/menu-editor/items/prod1');

    const [putUrl, putInit] = fetchMock.mock.calls[1]!;
    expect(putUrl).toBe('https://api.example.com/api/v1/locations/loc-default/menu-editor/items/prod1');
    expect(putInit.method).toBe('PUT');
    const form = putInit.body as FormData;
    expect(form.get('name')).toBe('Chicken Teriyaki'); // preserved
    expect(form.get('price')).toBe('9.99'); // updated
    expect(form.get('modifierIds')).toBe(JSON.stringify(['mod1']));
    expect(form.get('existingImages')).toBe(JSON.stringify(['https://cdn.example.com/1.jpg']));
    expect(putInit.headers['Content-Type']).toBeUndefined(); // multipart boundary set by fetch
  });
});

describe('set_product_availability', () => {
  it('PATCHes the availability endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
    await client.callTool({
      name: 'set_product_availability',
      arguments: { productId: 'prod1', availability: 'sold-out-today' },
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/api/v1/locations/loc-default/menu-editor/items/prod1/availability');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ availability: 'sold-out-today' });
  });
});

describe('delete_product', () => {
  it('DELETEs the product', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { message: 'deleted' }));
    await client.callTool({
      name: 'delete_product',
      arguments: { productId: 'prod1' },
    });
    expect(fetchMock.mock.calls[0]![1].method).toBe('DELETE');
  });
});

describe('get_integration_guide', () => {
  it('returns guidance without any network call', async () => {
    const result = await client.callTool({
      name: 'get_integration_guide',
      arguments: { topic: 'checkout' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(textOf(result)).toContain('orderingSessions.start');
  });

  it('covers the menu-import format', async () => {
    const result = await client.callTool({
      name: 'get_integration_guide',
      arguments: { topic: 'menu-import' },
    });
    expect(textOf(result)).toContain('/menu-import');
  });
});

describe('onboarding tools', () => {
  it('get_onboarding_flow returns the checklist without network', async () => {
    const result = await client.callTool({
      name: 'get_onboarding_flow',
      arguments: {},
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(textOf(result)).toContain('check_storefront_readiness');
    expect(textOf(result)).toContain('isOnboardingCompleted');
  });

  it('whoami fails without a session', async () => {
    const result = await client.callTool({ name: 'whoami', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('start_crave_auth');
  });

  it('whoami confirms auth without returning any token material', async () => {
    vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'secret-access-token');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        orgId: 'org_123',
        merchantId: 'merchant_123',
        locations: [{ id: 'loc-default', name: 'Demo Bistro' }],
      }),
    );
    const result = await client.callTool({ name: 'whoami', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toMatchObject({
      environment: 'sandbox',
      signedIn: true,
      source: 'env',
      endpoints: {
        dashboard: 'https://sandbox.dashboard.craveup.com',
        api: 'https://api.example.com',
        adminApi: 'https://admin.example.com',
        oauthIssuer: 'https://refined-mosquito-31.clerk.accounts.dev',
      },
      sessionContext: {
        orgId: 'org_123',
        merchantId: 'merchant_123',
      },
    });
    expect(textOf(result)).not.toContain('secret-access-token');
  });
});

describe('check_storefront_readiness', () => {
  it('combines menu, ordering, and payment checks', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          menus: [
            { isActive: true, categories: [{ products: [{ id: 'p1' }] }] },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(201, {
          errorMessage:
            'Restaurant is closed. Scheduled orders are not allowed.',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          locationId: 'loc-default',
          stripe: {
            connected: false,
            chargesEnabled: false,
            detailsSubmitted: false,
            mode: 'test',
            checkoutReady: true,
            usesPlatformTestPayments: true,
          },
          square: { connected: false },
        }),
      );

    const result = await client.callTool({
      name: 'check_storefront_readiness',
      arguments: {},
    });
    expect(result.isError).toBeFalsy();

    const payload = JSON.parse(textOf(result));
    expect(payload.ready).toBe(false);
    expect(payload.checks.menu.ok).toBe(true);
    expect(payload.checks.ordering.ok).toBe(false);
    expect(payload.checks.payments.ok).toBe(true);
    expect(payload.checks.payments.detail.toLowerCase()).toContain(
      'platform test payments',
    );
    expect(payload.nextSteps).toEqual([
      'open_location_for_orders or update_store_hours + set_takeout_enabled',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('location settings tools', () => {
  beforeEach(() => {
    vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'test-admin-token');
    vi.stubEnv('CRAVEUP_ADMIN_BASE_URL', 'https://admin.example.com');
  });

  it('open_location_for_orders patches hours, scheduled orders, and takeout', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          restaurantDisplayName: 'Sakura Asian Grill',
          taxRate: '8.25',
          taxRateInclusive: false,
          pickup: { feeFix: '0.00', feeRate: '0.00' },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { message: 'Store hours updated successfully' }))
      .mockResolvedValueOnce(jsonResponse(200, { message: 'Tax settings updated successfully' }))
      .mockResolvedValueOnce(jsonResponse(200, { message: 'Takeout settings updated successfully' }));

    const result = await client.callTool({
      name: 'open_location_for_orders',
      arguments: { locationId: 'loc-sakura' },
    });

    expect(result.isError).toBeFalsy();
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const [hoursUrl, hoursInit] = fetchMock.mock.calls[1]!;
    expect(hoursUrl).toBe('https://admin.example.com/api/v1/locations/loc-sakura/store-hours');
    expect(hoursInit.method).toBe('PATCH');
    expect(JSON.parse(hoursInit.body)).toHaveLength(7);

    const [, taxInit] = fetchMock.mock.calls[2]!;
    expect(JSON.parse(taxInit.body)).toMatchObject({
      taxRate: '8.25',
      isOrderOrderAheadAllowed: true,
    });

    const [, takeoutInit] = fetchMock.mock.calls[3]!;
    expect(JSON.parse(takeoutInit.body)).toMatchObject({ enabled: true });
  });

  it('set_scheduled_orders_enabled preserves tax settings from GET', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          taxRate: '6.00',
          taxRateInclusive: true,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { message: 'Tax settings updated successfully' }));

    const result = await client.callTool({
      name: 'set_scheduled_orders_enabled',
      arguments: { locationId: 'loc-1', enabled: true },
    });

    expect(result.isError).toBeFalsy();
    const [, taxInit] = fetchMock.mock.calls[1]!;
    expect(JSON.parse(taxInit.body)).toEqual({
      taxRate: '6.00',
      taxRateInclusive: true,
      isOrderOrderAheadAllowed: true,
    });
  });

  it('update_store_hours uses always_open preset by default', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { message: 'Store hours updated successfully' }));

    await client.callTool({
      name: 'update_store_hours',
      arguments: { locationId: 'loc-1' },
    });

    const [, init] = fetchMock.mock.calls[0]!;
    const schedule = JSON.parse(init.body);
    expect(schedule).toHaveLength(7);
    expect(schedule.every((day: { active: boolean }) => day.active)).toBe(true);
  });
});

describe('go-live tools', () => {
  beforeEach(() => {
    vi.stubEnv('CRAVEUP_ACCESS_TOKEN', 'test-admin-token');
    vi.stubEnv('CRAVEUP_ADMIN_BASE_URL', 'https://admin.example.com');
  });

  it('get_onboarding_status annotates pending steps with next actions', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        steps: [
          { id: 'subscription', isCompleted: true, required: false },
          {
            id: 'business-information',
            isCompleted: true,
            required: false,
          },
          { id: 'address', isCompleted: false },
          { id: 'hours', isCompleted: true },
          { id: 'menu', isCompleted: true },
          { id: 'fulfillment', isCompleted: true },
        ],
        allStepsCompleted: false,
        showCelebration: false,
      }),
    );

    const result = await client.callTool({
      name: 'get_onboarding_status',
      arguments: {},
    });

    expect(result.isError).toBeFalsy();
    const payload = JSON.parse(textOf(result));
    expect(payload.allStepsCompleted).toBe(false);
    const subscription = payload.steps.find(
      (s: { id: string }) => s.id === 'subscription',
    );
    expect(subscription.nextAction).toBeUndefined();
    const hours = payload.steps.find((s: { id: string }) => s.id === 'hours');
    expect(hours.nextAction).toBeUndefined();
    const businessInformation = payload.steps.find(
      (s: { id: string }) => s.id === 'business-information',
    );
    expect(businessInformation.nextAction).toBeUndefined();

    const [url] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://admin.example.com/api/v1/onboarding-steps');
  });

  it('create_location POSTs the location then PATCHes the address', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(201, {
          message: 'Location created successfully',
          location: {
            id: 'loc-new',
            restaurantDisplayName: 'Sakura Santa Monica',
            restaurantSlug: 'sakura-santa-monica',
            timezone: 'UTC',
            address: '',
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          message: 'Address updated successfully',
          addressData: {
            street: '123 Ocean Ave',
            lat: 34.0195,
            lng: -118.4912,
          },
        }),
      );

    const result = await client.callTool({
      name: 'create_location',
      arguments: {
        name: 'Sakura Santa Monica',
        address: {
          street: '123 Ocean Ave',
          city: 'Santa Monica',
          state: 'CA',
          zipCode: '90401',
          country: 'United States',
          lat: 34.0195,
          lng: -118.4912,
        },
      },
    });

    expect(result.isError).toBeFalsy();
    const payload = JSON.parse(textOf(result));
    expect(payload.id).toBe('loc-new');
    expect(payload.slug).toBe('sakura-santa-monica');

    const [createUrl, createInit] = fetchMock.mock.calls[0]!;
    expect(createUrl).toBe('https://admin.example.com/api/v1/locations');
    expect(createInit.method).toBe('POST');
    expect(JSON.parse(createInit.body)).toEqual({
      restaurantDisplayName: 'Sakura Santa Monica',
    });

    const [addressUrl, addressInit] = fetchMock.mock.calls[1]!;
    expect(addressUrl).toBe('https://admin.example.com/api/v1/locations/loc-new/address');
    expect(addressInit.method).toBe('PATCH');
    expect(JSON.parse(addressInit.body).lat).toBe(34.0195);
  });

  it('delete_location DELETEs the location id', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'loc-dup',
        name: 'Sakura Culver City Plaza',
        archivedAt: '2026-07-17T00:00:00.000Z',
        message: 'Location archived successfully',
      }),
    );

    const result = await client.callTool({
      name: 'delete_location',
      arguments: { locationId: 'loc-dup' },
    });
    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://admin.example.com/api/v1/locations/loc-dup');
    expect(init.method).toBe('DELETE');
  });

  it('list_locations GETs locations-stats', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { locations: [], totalCount: 0 }));
    const result = await client.callTool({
      name: 'list_locations',
      arguments: { limit: 50 },
    });
    expect(result.isError).toBeFalsy();
    expect(fetchMock.mock.calls[0]![0]).toBe('https://admin.example.com/api/v1/locations-stats?limit=50');
  });

  it('set_location_address PATCHes the address without lat/lng', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        message: 'Address updated successfully',
        addressData: { street: '123 Main St' },
      }),
    );

    const result = await client.callTool({
      name: 'set_location_address',
      arguments: {
        locationId: 'loc-1',
        street: '123 Main St',
        city: 'San Francisco',
        state: 'CA',
        zipCode: '94103',
        country: 'United States',
      },
    });

    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://admin.example.com/api/v1/locations/loc-1/address');
    expect(init.method).toBe('PATCH');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      street: '123 Main St',
      country: 'United States',
    });
    expect(body.lat).toBeUndefined();
  });

  it('set_fulfillment_methods PATCHes the methods array', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        message: 'Fulfillment methods updated successfully',
      }),
    );

    const result = await client.callTool({
      name: 'set_fulfillment_methods',
      arguments: {
        locationId: 'loc-1',
        fulfillmentMethods: ['takeout', 'delivery'],
      },
    });

    expect(result.isError).toBeFalsy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://admin.example.com/api/v1/locations/loc-1/fulfillment-methods');
    expect(JSON.parse(init.body)).toEqual({
      fulfillmentMethods: ['takeout', 'delivery'],
    });
  });

  it('start_subscription_checkout explains that sandbox does not require a subscription', async () => {
    const result = await client.callTool({
      name: 'start_subscription_checkout',
      arguments: { priceId: 'price_123' },
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('not required in sandbox');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('list_subscription_plans skips billing in sandbox', async () => {
    const result = await client.callTool({
      name: 'list_subscription_plans',
      arguments: {},
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('not required in sandbox');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
