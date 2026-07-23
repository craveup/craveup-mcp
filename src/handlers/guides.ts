/**
 * Implementation guidance served through the `get_integration_guide` tool so
 * coding agents wire up Crave.js from documented patterns instead of
 * hallucinating endpoints.
 */

export const GUIDE_TOPICS = ['storefront-setup', 'display-menu', 'checkout', 'menu-import'] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

export const GUIDES: Record<GuideTopic, string> = {
  'storefront-setup': `# Crave storefront setup

Install the SDK and create a client. The API key is a location-scoped storefront
key (crv_test_… / crv_live_…) created in Crave Business Manager → Settings →
Developer → API Keys.

\`\`\`ts
import { createStorefrontClient } from '@craveup/storefront-sdk';

const storefront = createStorefrontClient({
  apiKey: process.env.CRAVEUP_API_KEY!,   // NEVER ship a merchant/admin key to clients
  // baseUrl: 'https://api.craveup.com',  // default; override only for staging
});
\`\`\`

Environment variables to wire into the generated app (Expo example):

\`\`\`
EXPO_PUBLIC_CRAVEUP_API_KEY=crv_test_…
EXPO_PUBLIC_CRAVEUP_LOCATION_ID=loc_…
# EXPO_PUBLIC_CRAVEUP_BASE_URL=…        # staging only
\`\`\`

All storefront REST endpoints live under /api/v1/locations/{locationId}/… and
authenticate with the X-API-Key header. The SDK exposes them as
storefront.orderingSessions, storefront.cart, storefront.payments, and a raw
storefront.http escape hatch for endpoints without wrappers.`,

  'display-menu': `# Displaying a Crave menu

Fetch the menu bundle (menus → categories → products):

\`\`\`ts
interface MenusResponse {
  menus: {
    id: string;
    name: string;
    isActive: boolean;
    categories: {
      id: string;
      name: string;
      products: {
        id: string;
        name: string;
        description?: string | null;
        price: string;          // decimal string, e.g. "8.99"
        displayPrice: string;   // pre-formatted, may be a range with modifiers
        currency: string;
        availability: string;   // 'available' | 'sold-out-today' | 'sold-out-indefinitely'
        images?: string[];
        nutrition?: { calorieCount?: number | null } | null;
      }[];
    }[];
  }[];
  popularProducts: { id: string }[];
}

const response = await storefront.http.get<MenusResponse>(
  \`/api/v1/locations/\${LOCATION_ID}/menus\`,
  { query: { menuOnly: 'true' } },   // or pass orderDate + orderTime for scheduling
);
const menu = response.menus.find((m) => m.isActive) ?? response.menus[0];
\`\`\`

Rules of thumb:
- Filter products to availability === 'available' before rendering.
- Use displayPrice for price labels (it already handles modifier ranges).
- For the item detail screen, fetch the full modifier tree:
  GET /api/v1/locations/{locationId}/products/{productId}.`,

  checkout: `# Crave checkout flow

The documented sequence (all via @craveup/storefront-sdk):

\`\`\`ts
// 1. Start an ordering session (creates a server-side cart)
const session = await storefront.orderingSessions.start(LOCATION_ID, {
  marketplaceId: LOCATION_ID,
});
const cartId = session.cartId!;

// 2. Replay the local cart into the server cart
await storefront.cart.addItem(LOCATION_ID, cartId, {
  productId,
  quantity,
  selections,                    // SelectedModifierTypes[] from the product's modifier tree
  itemUnavailableAction: 'remove_item',
});

// 3. Order time, customer, gratuity
await storefront.cart.updateOrderTime(LOCATION_ID, cartId, { pickupType: 'ASAP' });
await storefront.cart.validateAndUpdateCustomer(LOCATION_ID, cartId, {
  customerName,
  emailAddress,
});
await storefront.cart.updateGratuity(LOCATION_ID, cartId, { amount: '2.00' });

// 4. Read back priced totals, then create the Stripe PaymentIntent
const cart = await storefront.cart.get(LOCATION_ID, cartId);
const intent = await storefront.payments.createIntent(LOCATION_ID, cartId);
// confirm intent.clientSecret with Stripe.js / the Stripe mobile SDK
\`\`\`

Money values are decimal strings ("12.99"). Multiply by 100 for minor units.`,

  'menu-import': `# Bulk menu import (admin)

POST /api/v1/locations/{locationId}/menu-import with a merchant API key
(X-API-Key). One JSON document describes the whole menu tree; images are
referenced by URL and sideloaded server-side. Re-importing upserts by name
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

Response: { success, menuId, categoryIds, productIds, counts }. The storefront
GET /menus endpoint serves the imported menu immediately — generated apps pick
it up without changes. Prefer the import_menu MCP tool over calling this
endpoint by hand.`,
};
