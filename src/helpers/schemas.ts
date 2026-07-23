import { z } from 'zod';

/**
 * Mirrors `menuImportSchema` from @craveup/types (kept standalone so the
 * published package has no workspace dependencies). The server re-validates,
 * so drift fails loudly with a 400 rather than silently.
 */

export const priceString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Price must be a decimal string like "8.99"');

export const availabilityEnum = z.enum(['available', 'sold-out-today', 'sold-out-indefinitely']);

export const modifierItemInput = z.object({
  name: z.string().min(1).max(80).describe('Option name, e.g. "White Rice"'),
  price: priceString.default('0').describe('Price delta as a decimal string, "0" for free'),
  maxQuantity: z.number().int().min(1).default(1),
});

export const modifierGroupInput = z.object({
  name: z.string().min(1).max(80).describe('Group name, e.g. "Choose your base"'),
  description: z.string().default(''),
  rule: z
    .object({ min: z.number().int().min(0), max: z.number().int().min(1) })
    .default({ min: 0, max: 1 })
    .describe('Selection rule: min 1 / max 1 means required single choice'),
  items: z.array(modifierItemInput).min(1),
});

export const productInput = z.object({
  name: z.string().min(1).max(100),
  description: z.string().default(''),
  price: priceString,
  imageUrls: z
    .array(z.string().url())
    .max(6)
    .default([])
    .describe('Publicly fetchable image URLs; Crave sideloads them into its image CDN'),
  calorieCount: z.number().int().min(0).optional(),
  availability: availabilityEnum.default('available'),
  modifierGroups: z.array(modifierGroupInput).default([]),
});

export const categoryInput = z.object({
  name: z.string().min(1).max(100),
  description: z.string().default(''),
  products: z.array(productInput).min(1),
});

export const menuImportInput = {
  locationId: z
    .string()
    .optional()
    .describe('Crave location id; omit to use the CRAVEUP_LOCATION_ID default'),
  menu: z
    .object({
      name: z.string().min(1).max(50).default('Main Menu'),
      description: z.string().default(''),
      isActive: z.boolean().default(true),
    })
    .default({})
    .describe('Menu-level settings; the menu is activated by default'),
  categories: z
    .array(categoryInput)
    .min(1)
    .describe('The full menu tree: categories containing products, in display order'),
};
