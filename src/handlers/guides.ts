/**
 * Implementation guidance served through the `get_integration_guide` tool so
 * coding agents wire up Crave.js from documented patterns instead of
 * hallucinating endpoints.
 */

export const GUIDE_TOPICS = [
  "storefront-setup",
  "display-menu",
  "checkout",
  "menu-import",
] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

export const GUIDES: Record<GuideTopic, string> = {
  "storefront-setup": `# Crave storefront setup

Install the SDK and create a direct public client. Browser and mobile storefronts
use the explicit API origin and do not contain a Crave API key or depend on a BFF.

\`\`\`ts
import { createStorefrontClient } from '@craveup/storefront-sdk';

const storefront = createStorefrontClient({
  baseUrl: process.env.EXPO_PUBLIC_CRAVEUP_API_URL!,
  getAuthToken: () => customerSessionJwt,
  sessionStore,
});
\`\`\`

Environment variables to wire into an Expo app:

\`\`\`
EXPO_PUBLIC_CRAVEUP_API_URL=https://api.craveup.com
EXPO_PUBLIC_CRAVEUP_LOCATION_ID=loc_…
\`\`\`

Public REST endpoints live under /api/v1/storefront. Published catalog reads are
anonymous, guest carts use a scoped cart capability managed by the SDK session
store, and customer resources use the customer JWT. Keep private management keys
only in trusted server, CLI, or MCP environments.`,

  "display-menu": `# Displaying a Crave menu

Fetch the published menu bundle (menus → categories → products):

\`\`\`ts
const response = await storefront.menus.list(LOCATION_ID, { menuOnly: true });
const menu = response.menus.find((candidate) => candidate.isActive) ?? response.menus[0];
\`\`\`

Rules of thumb:
- Filter products to availability === 'available' before rendering.
- Use displayPrice for price labels because it handles modifier ranges.
- Fetch a product's full modifier tree with storefront.products.get(locationId, productId).
- The equivalent REST paths are /api/v1/storefront/locations/{locationId}/menus and
  /api/v1/storefront/locations/{locationId}/products/{productId}.`,

  checkout: `# Crave checkout flow

The SDK owns guest cart capabilities, revisions, and idempotency headers:

\`\`\`ts
// 1. Start an ordering session and persist the returned scoped cart capability.
const { cart } = await storefront.orderingSessions.start(LOCATION_ID, {
  fulfillmentMethod: 'takeout',
  marketplaceId: 'mobile',
});

// 2. Add server-priced products.
await storefront.cart.addItem(LOCATION_ID, cart.id, {
  productId,
  quantity: 1,
  selections,
  itemUnavailableAction: 'remove_item',
});

// 3. Set order time, customer details, and gratuity.
await storefront.cart.updateOrderTime(LOCATION_ID, cart.id, { pickupType: 'ASAP' });
await storefront.cart.validateAndUpdateCustomer(LOCATION_ID, cart.id, {
  customerName,
  emailAddress,
});
await storefront.cart.updateGratuity(LOCATION_ID, cart.id, { amount: '2.00' });

// 4. Atomically create the order before any Stripe customer action.
const currentCart = await storefront.cart.get(LOCATION_ID, cart.id);
const outcome = await storefront.checkout.submitOrder(LOCATION_ID, cart.id, {
  acceptedCatalogEvidence,
  acceptedDiscountEvidence,
  collectionMode: 'ONLINE',
  customerConfirmationRevision,
  quoteFingerprint: currentCart.quoteFingerprint,
}, { idempotencyKey, revision: currentCart.revision });
// CUSTOMER_ACTION_REQUIRED is always Stripe. Confirm through Stripe.js, then
// poll checkout.getOrderSubmissionOutcome with outcome.attemptId.
\`\`\`

Money values are decimal strings such as "12.99". Never trust client-supplied totals,
and do not blindly retry CART_CONFLICT; refresh and reconcile the current cart first.

The browser never selects a provider or connected account. Square, Clover, and Toast collection
is provider-native pay-at-store behavior exposed by certified operational adapters, not browser
checkout.`,

  "menu-import": `# Bulk menu import (private admin integration)

POST /api/v1/locations/{locationId}/menu-import with a private merchant API key
(X-API-Key) from a trusted server, CLI, or MCP process. Never expose this key in a
browser or mobile bundle. One JSON document describes the whole menu tree; images
are referenced by URL and sideloaded server-side. Re-importing upserts by name
(case-insensitive, per location), so retries and corrections are safe.

\`\`\`jsonc
{
  "menu": { "name": "Main Menu", "isActive": true },
  "categories": [
    {
      "name": "Teriyaki",
      "products": [
        {
          "name": "Chicken Teriyaki",
          "description": "Grilled chicken, signature sauce",
          "price": "8.99",
          "imageUrls": ["https://example.com/chicken.jpg"],
          "calorieCount": 590,
          "modifierGroups": [
            {
              "name": "Base",
              "rule": { "min": 1, "max": 1 },
              "items": [
                { "name": "White Rice", "price": "0" },
                { "name": "Brown Rice", "price": "0.50" }
              ]
            }
          ]
        }
      ]
    }
  ]
}
\`\`\`

Response: { success, menuId, categoryIds, productIds, counts }. The public Storefront
API serves the imported menu immediately. Prefer the import_menu MCP tool over calling
this private endpoint by hand.`,
};
