import type { CraveClient } from "../clients/crave-client.js";
import type { CraveEnvironment } from "@craveup/cli/environment";
import { encodeApiPathSegment } from "../helpers/api-path.js";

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
      processor: "STRIPE" | null;
      connected: boolean;
      checkoutReady: boolean;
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

type OrderingReadinessResult =
  | { ready: true; fulfillmentMethod: string }
  | { ready: false; fulfillmentMethod: string; reason: string };

interface IntegrationsStatus {
  restaurantOrderProcessor?: "SQUARE" | "STRIPE" | null;
  stripe?: {
    connected?: boolean;
    chargesEnabled?: boolean;
    detailsSubmitted?: boolean;
    payoutsEnabled?: boolean;
    mode?: "live" | "test";
    checkoutReady?: boolean;
    usesPlatformTestPayments?: boolean;
    actionRequired?: string | null;
  };
  square?: {
    connected?: boolean;
    checkoutReady?: boolean;
    actionRequired?: string | null;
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
): StorefrontReadiness["checks"]["menu"] {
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
    detail: "No products on the storefront menu",
    hint: "import_menu then list_menus to verify",
  };
}

export function checkOrdering(
  readiness: OrderingReadinessResult,
): StorefrontReadiness["checks"]["ordering"] {
  if (readiness.ready) {
    return {
      ok: true,
      detail: `${readiness.fulfillmentMethod} ordering is available`,
    };
  }
  return {
    ok: false,
    detail: readiness.reason || "Ordering is not available",
    hint: "open_location_for_orders or update_store_hours + set_takeout_enabled",
  };
}

export function checkPayments(
  integrations: IntegrationsStatus,
): StorefrontReadiness["checks"]["payments"] {
  const stripe = integrations.stripe;
  const connected = Boolean(stripe?.connected);
  const chargesEnabled = Boolean(stripe?.chargesEnabled);
  const detailsSubmitted = Boolean(stripe?.detailsSubmitted);
  const usesPlatformTestPayments = Boolean(stripe?.usesPlatformTestPayments);
  const checkoutReady = Boolean(stripe?.checkoutReady ?? chargesEnabled);

  if (checkoutReady) {
    return {
      ok: true,
      processor: "STRIPE",
      connected,
      checkoutReady,
      detail: usesPlatformTestPayments
        ? "Stripe platform test payments are ready for online checkout"
        : "Stripe is ready for online checkout",
    };
  }

  if (connected) {
    return {
      ok: false,
      processor: "STRIPE",
      connected,
      checkoutReady,
      detail: detailsSubmitted
        ? "Stripe connected — finish hosted onboarding (charges not enabled yet)"
        : "Stripe account created — complete Stripe-hosted KYC/onboarding",
      hint: "craveup integrations add stripe (opens Stripe Connect in browser)",
    };
  }

  return {
    ok: false,
    processor: null,
    connected: false,
    checkoutReady,
    detail: "Stripe Connect not set up",
    hint: "craveup integrations add stripe (Stripe handles KYC/AML and banking)",
  };
}

function buildNextSteps(checks: StorefrontReadiness["checks"]): string[] {
  const steps: string[] = [];
  if (!checks.menu.ok && checks.menu.hint) steps.push(checks.menu.hint);
  if (!checks.ordering.ok && checks.ordering.hint)
    steps.push(checks.ordering.hint);
  if (!checks.payments.ok && checks.payments.hint)
    steps.push(checks.payments.hint);
  if (steps.length === 0) {
    steps.push(
      "Storefront configuration checks pass — run the app and exercise catalog and cart flows",
    );
    steps.push(
      "For the dashboard checklist (subscription, business info, address), use get_onboarding_status",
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
  const locationPathSegment = encodeApiPathSegment(id);

  const [menuBundle, orderingReadiness, integrations] = await Promise.all([
    client.request<MenuBundle>(
      `/api/v1/storefront/locations/${locationPathSegment}/menus?menuOnly=true`,
      {
        auth: "public",
      },
    ),
    client.request<OrderingReadinessResult>(
      `/api/v1/storefront/locations/${locationPathSegment}/ordering-readiness?fulfillmentMethod=takeout`,
      { auth: "public" },
    ),
    client.request<IntegrationsStatus>(
      `/api/v1/locations/${locationPathSegment}/integrations/status`,
    ),
  ]);

  const checks = {
    menu: checkMenu(menuBundle),
    ordering: checkOrdering(orderingReadiness),
    payments: checkPayments(integrations),
  };

  return {
    locationId: id,
    ready: checks.menu.ok && checks.ordering.ok && checks.payments.ok,
    checks,
    nextSteps: buildNextSteps(checks),
  };
}
