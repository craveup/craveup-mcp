import type { CraveClient } from '../clients/crave-client.js';
import type { CraveEnvironment } from '@craveup/cli/environment';

export interface ReadinessCheck {
  ok: boolean;
  detail: string;
  hint?: string;
}

export interface StorefrontReadiness {
  locationId: string;
  ready: boolean;
  checks: {
    menu: ReadinessCheck & { productCount: number };
    ordering: ReadinessCheck;
    payments: ReadinessCheck & {
      connected: boolean;
      chargesEnabled: boolean;
      detailsSubmitted: boolean;
      mode: 'live' | 'test';
      checkoutReady: boolean;
      usesPlatformTestPayments: boolean;
    };
  };
  nextSteps: string[];
}

interface MenuBundle {
  menus?: Array<{
    isActive?: boolean;
    categories?: Array<{ products?: unknown[] }>;
  }>;
}

interface OrderingSessionResult {
  cartId?: string;
  errorMessage?: string;
}

interface IntegrationsStatus {
  stripe?: {
    connected?: boolean;
    chargesEnabled?: boolean;
    detailsSubmitted?: boolean;
    payoutsEnabled?: boolean;
    mode?: 'live' | 'test';
    checkoutReady?: boolean;
    usesPlatformTestPayments?: boolean;
  };
}

export function countMenuProducts(bundle: MenuBundle): number {
  let count = 0;
  for (const menu of bundle.menus ?? []) {
    if (menu.isActive === false) continue;
    for (const category of menu.categories ?? []) {
      count += category.products?.length ?? 0;
    }
  }
  if (count > 0) return count;
  for (const menu of bundle.menus ?? []) {
    for (const category of menu.categories ?? []) {
      count += category.products?.length ?? 0;
    }
  }
  return count;
}

export function checkMenu(
  bundle: MenuBundle,
): StorefrontReadiness['checks']['menu'] {
  const productCount = countMenuProducts(bundle);
  if (productCount > 0) {
    return {
      ok: true,
      productCount,
      detail: `${productCount} product(s) on the live menu`,
    };
  }
  return {
    ok: false,
    productCount: 0,
    detail: 'No products on the storefront menu',
    hint: 'import_menu then list_menus to verify',
  };
}

export function checkOrdering(
  session: OrderingSessionResult,
): StorefrontReadiness['checks']['ordering'] {
  const error = session.errorMessage?.trim();
  if (session.cartId && !error) {
    return {
      ok: true,
      detail: 'Ordering session started (takeout)',
    };
  }
  return {
    ok: false,
    detail: error || 'Could not start an ordering session',
    hint: 'open_location_for_orders or update_store_hours + set_takeout_enabled',
  };
}

export function checkPayments(
  stripe: IntegrationsStatus['stripe'],
  environment: CraveEnvironment,
): StorefrontReadiness['checks']['payments'] {
  const connected = Boolean(stripe?.connected);
  const chargesEnabled = Boolean(stripe?.chargesEnabled);
  const detailsSubmitted = Boolean(stripe?.detailsSubmitted);
  const mode = stripe?.mode ?? (environment === 'sandbox' ? 'test' : 'live');
  const usesPlatformTestPayments = Boolean(stripe?.usesPlatformTestPayments);
  const checkoutReady = Boolean(stripe?.checkoutReady ?? chargesEnabled);

  if (checkoutReady) {
    return {
      ok: true,
      connected,
      chargesEnabled,
      detailsSubmitted,
      mode,
      checkoutReady,
      usesPlatformTestPayments,
      detail: usesPlatformTestPayments
        ? 'Platform test payments enabled — sandbox checkout ready without merchant Stripe onboarding'
        : 'Stripe charges enabled — checkout ready',
    };
  }

  if (connected) {
    return {
      ok: false,
      connected,
      chargesEnabled,
      detailsSubmitted,
      mode,
      checkoutReady,
      usesPlatformTestPayments,
      detail: detailsSubmitted
        ? 'Stripe connected — finish hosted onboarding (charges not enabled yet)'
        : 'Stripe account created — complete Stripe-hosted KYC/onboarding',
      hint: 'craveup integrations add stripe (opens Stripe Connect in browser)',
    };
  }

  return {
    ok: false,
    connected: false,
    chargesEnabled: false,
    detailsSubmitted: false,
    mode,
    checkoutReady,
    usesPlatformTestPayments,
    detail: 'Stripe Connect not set up',
    hint: 'craveup integrations add stripe (Stripe handles KYC/AML and banking)',
  };
}

function buildNextSteps(checks: StorefrontReadiness['checks']): string[] {
  const steps: string[] = [];
  if (!checks.menu.ok && checks.menu.hint) steps.push(checks.menu.hint);
  if (!checks.ordering.ok && checks.ordering.hint)
    steps.push(checks.ordering.hint);
  if (!checks.payments.ok && checks.payments.hint)
    steps.push(checks.payments.hint);
  if (steps.length === 0) {
    steps.push('Storefront is ready — run the app or place a test order');
    steps.push(
      'For the dashboard checklist (subscription, business info, address), use get_onboarding_status',
    );
  }
  return steps;
}

export async function evaluateStorefrontReadiness(
  client: CraveClient,
  environment: CraveEnvironment,
  locationId?: string,
): Promise<StorefrontReadiness> {
  const id = client.resolveLocationId(locationId);

  const [menuBundle, orderingSession, integrations] = await Promise.all([
    client.request<MenuBundle>(`/api/v1/locations/${id}/menus?menuOnly=true`),
    client.request<OrderingSessionResult>(
      `/api/v1/locations/${id}/ordering-sessions`,
      {
        method: 'POST',
        body: { fulfillmentMethod: 'takeout' },
      },
    ),
    client.request<IntegrationsStatus>(
      `/api/v1/locations/${id}/integrations/status`,
    ),
  ]);

  const checks = {
    menu: checkMenu(menuBundle),
    ordering: checkOrdering(orderingSession),
    payments: checkPayments(integrations.stripe, environment),
  };

  return {
    locationId: id,
    ready: checks.menu.ok && checks.ordering.ok && checks.payments.ok,
    checks,
    nextSteps: buildNextSteps(checks),
  };
}
