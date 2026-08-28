import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CraveClient } from '../clients/crave-client.js';
import { evaluateStorefrontReadiness } from '../handlers/readiness.js';
import { GUIDE_TOPICS, GUIDES, type GuideTopic } from '../handlers/guides.js';
import { encodeApiPathSegment } from '../helpers/api-path.js';
import type { CraveMcpConfig } from '../helpers/config.js';
import { availabilityEnum, menuImportInput, priceString } from '../helpers/schemas.js';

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

const run = async (fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
};

interface MenuEditorProduct {
  id: string;
  name: string;
  description: string;
  price: string;
  availability: string;
  images: string[];
  modifierIds: string[];
}

export function registerTools(
  server: McpServer,
  client: CraveClient,
  config: CraveMcpConfig,
): void {
  server.registerTool(
    'import_menu',
    {
      title: 'Import a full menu into Crave',
      description:
        'Store a complete menu (categories, products, prices, image URLs, modifiers) at a Crave ' +
        'location in one call. Use this after extracting a menu from a website, PDF, or photos. ' +
        'Idempotent: re-importing updates existing items by name instead of duplicating. Forces ' +
        'menu.isActive=true unless explicitly set false. Follow with set_menu_active if needed.',
      inputSchema: menuImportInput,
    },
    async ({ locationId, ...payload }) =>
      run(() => {
        const menu = {
          ...(payload.menu ?? {}),
          // Default active for storefront; explicit false from the caller wins.
          isActive: payload.menu?.isActive !== false,
        };
        return client.request(
          `/api/v1/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menu-import`,
          { method: 'POST', body: { ...payload, menu } },
        );
      }),
  );

  server.registerTool(
    'set_menu_active',
    {
      title: 'Activate or deactivate a menu',
      description:
        'Set menu.isActive explicitly so the storefront serves it without falling back to an ' +
        'inactive first menu. Prefer after import_menu when list_menus shows isActive:false. ' +
        'Requires CRAVEUP_API_KEY.',
      inputSchema: {
        locationId: z.string().optional(),
        menuId: z.string().min(1),
        isActive: z.boolean().default(true),
      },
    },
    async ({ locationId, menuId, isActive }) =>
      run(() =>
        client.request(
          `/api/v1/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menu-editor/menus/${encodeApiPathSegment(menuId)}/active`,
          { method: 'PATCH', body: { isActive } },
        ),
      ),
  );

  server.registerTool(
    'list_menus',
    {
      title: 'List menus at a location',
      description:
        'Read back the menus exactly as the storefront API serves them (menus → categories → ' +
        'products). Use to verify an import or inspect current state.',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use the CRAVEUP_LOCATION_ID default'),
      },
    },
    async ({ locationId }) =>
      run(() =>
        client.request(
          `/api/v1/storefront/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menus?menuOnly=true`,
          { auth: 'public' },
        ),
      ),
  );

  server.registerTool(
    'get_product',
    {
      title: 'Get a product',
      description: 'Fetch one product (menu-editor view) by id, including its modifier group ids.',
      inputSchema: {
        locationId: z.string().optional(),
        productId: z.string(),
      },
    },
    async ({ locationId, productId }) =>
      run(() =>
        client.request(
          `/api/v1/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menu-editor/items/${encodeApiPathSegment(productId)}`,
        ),
      ),
  );

  server.registerTool(
    'update_product',
    {
      title: 'Update a product',
      description:
        "Change a product's name, description, price, or availability. Fields you omit keep " +
        'their current values. Use import_menu for structural changes (images, modifiers).',
      inputSchema: {
        locationId: z.string().optional(),
        productId: z.string(),
        name: z.string().min(3).max(50).optional(),
        description: z.string().optional(),
        price: priceString.optional(),
        availability: availabilityEnum.optional(),
      },
    },
    async ({ locationId, productId, ...updates }) =>
      run(async () => {
        const location = client.resolveLocationId(locationId);
        const current = await client.request<MenuEditorProduct>(
          `/api/v1/locations/${encodeApiPathSegment(location)}/menu-editor/items/${encodeApiPathSegment(productId)}`,
        );

        // The menu-editor update endpoint is multipart and requires the full
        // document, so merge the requested changes over the current state.
        const formData = new FormData();
        formData.append('name', updates.name ?? current.name);
        formData.append('description', updates.description ?? current.description ?? '');
        formData.append('price', updates.price ?? current.price);
        formData.append('availability', updates.availability ?? current.availability);
        formData.append('modifierIds', JSON.stringify(current.modifierIds ?? []));
        formData.append('existingImages', JSON.stringify(current.images ?? []));

        return client.request(
          `/api/v1/locations/${encodeApiPathSegment(location)}/menu-editor/items/${encodeApiPathSegment(productId)}`,
          {
            method: 'PUT',
            formData,
          },
        );
      }),
  );

  server.registerTool(
    'set_product_availability',
    {
      title: 'Set product availability',
      description: 'Mark a product available or sold out (today / indefinitely).',
      inputSchema: {
        locationId: z.string().optional(),
        productId: z.string(),
        availability: availabilityEnum,
      },
    },
    async ({ locationId, productId, availability }) =>
      run(() =>
        client.request(
          `/api/v1/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menu-editor/items/${encodeApiPathSegment(productId)}/availability`,
          { method: 'PATCH', body: { availability } },
        ),
      ),
  );

  server.registerTool(
    'delete_product',
    {
      title: 'Delete a product',
      description: 'Remove a product from the location. Category references are cleaned up.',
      inputSchema: {
        locationId: z.string().optional(),
        productId: z.string(),
      },
    },
    async ({ locationId, productId }) =>
      run(() =>
        client.request(
          `/api/v1/locations/${encodeApiPathSegment(client.resolveLocationId(locationId))}/menu-editor/items/${encodeApiPathSegment(productId)}`,
          { method: 'DELETE' },
        ),
      ),
  );

  server.registerTool(
    'check_storefront_readiness',
    {
      title: 'Check if a location can accept storefront orders',
      description:
        'Hybrid wizard readiness probe: verifies menu has products, a read-only ordering-readiness ' +
        'GET reports takeout availability without creating a cart, and payment configuration is ready. ' +
        'Connected Square is authoritative and must itself be ready; otherwise Stripe is used. ' +
        'It does not create a PaymentIntent or Square payment. ' +
        'Does not use dashboard isOnboardingCompleted. ' +
        'Public probes use the direct Storefront API; private integration status still requires CRAVEUP_API_KEY.',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use CRAVEUP_LOCATION_ID'),
      },
    },
    async ({ locationId }) =>
      run(() => evaluateStorefrontReadiness(client, config.environment, locationId)),
  );

  server.registerTool(
    'get_integration_guide',
    {
      title: 'Get Crave.js implementation guidance',
      description:
        'Documented patterns for implementing a Crave storefront: SDK setup, menu display, ' +
        'checkout flow, and the bulk menu import format. Read the relevant guide before ' +
        'writing storefront code.',
      inputSchema: {
        topic: z.enum(GUIDE_TOPICS).describe('Which guide to fetch'),
      },
    },
    async ({ topic }) => ({
      content: [{ type: 'text' as const, text: GUIDES[topic as GuideTopic] }],
    }),
  );
}
