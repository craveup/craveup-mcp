import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CraveClient } from '../clients/crave-client.js';
import { encodeApiPathSegment } from '../helpers/api-path.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

interface DiscountRecord {
  id?: string;
  code: string;
  [key: string]: unknown;
}

const ok = (payload: unknown): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
});

const fail = (error: unknown): ToolResult => ({
  isError: true,
  content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
});

const run = async (fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
};

const codeSchema = z
  .string()
  .min(6)
  .max(24)
  .regex(/^[a-z0-9]+$/i, 'Discount code must be alphanumeric');
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const timeSchema = z.string().regex(/^(0?[1-9]|1[0-2]):[0-5]\d\s?(AM|PM)$/i, 'Use 12-hour time, for example 9:00 AM');
const amountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Amount must be a positive numeric string')
  .refine((value) => Number(value) > 0, 'Amount must be greater than zero');

export function registerDiscountTools(server: McpServer, client: CraveClient): void {
  server.registerTool(
    'list_discounts',
    {
      title: 'List location discounts',
      description:
        'List every discount configured for one authorized location. Requires a Crave merchant API ' +
        'key; the API verifies that the key can access the requested location.',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use CRAVEUP_LOCATION_ID'),
      },
    },
    async ({ locationId }) =>
      run(() => {
        const id = client.resolveLocationId(locationId);
        return client.request(`/api/v1/locations/${encodeApiPathSegment(id)}/discounts`);
      }),
  );

  server.registerTool(
    'create_order_discount',
    {
      title: 'Create an order-level discount',
      description:
        'Idempotently create an order-level promo code at one authorized location. If the code ' +
        'already exists, returns it without creating a duplicate. Percentage amounts must be at ' +
        'most 100. Use list_discounts afterward to verify the stored configuration.',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use CRAVEUP_LOCATION_ID'),
        code: codeSchema,
        description: z.string().max(240).default(''),
        isFixed: z.boolean(),
        amount: amountSchema,
        disabled: z.boolean().default(false),
        maxUsage: z.number().int().nonnegative().default(0),
        oncePerOrder: z.boolean().default(true),
        oncePerCustomer: z.boolean().default(false),
        minPurchaseAmount: amountSchema.nullable().default(null),
        minItemsQuantity: z.number().int().positive().nullable().default(null),
        startTime: timeSchema.default('12:00 AM'),
        expireTime: timeSchema.default('11:59 PM'),
        startDate: dateSchema,
        expireDate: dateSchema,
      },
    },
    async ({ locationId, code, ...discount }) =>
      run(async () => {
        if (!discount.isFixed && Number(discount.amount) > 100) {
          throw new Error('Percentage discounts cannot exceed 100.');
        }
        if (discount.minPurchaseAmount !== null && discount.minItemsQuantity !== null) {
          throw new Error('Choose either a minimum purchase amount or minimum item quantity, not both.');
        }
        const id = client.resolveLocationId(locationId);
        const normalizedCode = code.toUpperCase();
        const existing = await client.request<DiscountRecord[]>(
          `/api/v1/locations/${encodeApiPathSegment(id)}/discounts`,
        );
        const match = existing.find((candidate) => candidate.code.toUpperCase() === normalizedCode);
        if (match) {
          return { created: false, locationId: id, discount: match };
        }

        const created = await client.request<DiscountRecord>(
          `/api/v1/locations/${encodeApiPathSegment(id)}/discounts`,
          {
            method: 'POST',
            body: {
              ...discount,
              code: normalizedCode,
              scope: 'order',
              categories: [],
              products: [],
            },
          },
        );
        return { created: true, locationId: id, discount: created };
      }),
  );
}
