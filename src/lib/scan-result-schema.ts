import { z } from "zod";

import { colorSwatchSchema } from "./dovetail-spec";

export const scanModeSchema = z.enum(["balanced", "budget", "designer"]);
export const roomFilterSchema = z.enum(["all", "ikea_only", "rent_friendly"]);

export const storeProductSchema = z.object({
  title: z.string().min(1),
  storeName: z.string().min(1),
  priceUsd: z.number().finite().nonnegative(),
  originalCurrency: z.string().min(1),
  buyUrl: z.string().min(1),
  imageUrl: z.string().min(1).optional(),
  isIkea: z.boolean(),
  isTrustedStore: z.boolean(),
  matchType: z.enum(["exact", "similar", "ikea_dupe"]),
  monidTool: z.string().min(1),
});

const roomPinItemSchema = z.object({
  pinNumber: z.number().int().positive(),
  name: z.string().min(1),
  category: z.string().min(1),
  material: z.string().min(1),
  color: z.string().min(1),
  searchQuery: z.string().min(1),
  ikeaQuery: z.string().min(1),
  x: z.number().finite().min(0).max(100),
  y: z.number().finite().min(0).max(100),
  estimatedTier: z.enum(["budget", "mid", "designer"]),
});

export const scannedRoomItemSchema = roomPinItemSchema.extend({
  primaryProduct: storeProductSchema.nullable(),
  ikeaAlternative: storeProductSchema.nullable(),
  allOptions: z.array(storeProductSchema),
});

export const scanResultSchema = z.object({
  roomStyle: z.string().min(1),
  vibeSummary: z.string().min(1),
  colorPalette: z.array(colorSwatchSchema).min(1).max(8),
  items: z.array(scannedRoomItemSchema).min(1).max(8),
  monidTelemetry: z.object({
    totalCalls: z.number().int().nonnegative(),
    toolsUsed: z.array(z.string().min(1)),
    trustedStoreCount: z.number().int().nonnegative(),
    durationMs: z.number().finite().nonnegative(),
    estimatedCostUsd: z.number().finite().nonnegative(),
  }),
});
