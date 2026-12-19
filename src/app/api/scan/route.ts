import { createHash } from "node:crypto";
import { z } from "zod";

import { createMonidClient, rankProductsByVisualRelevance, type MonidClient } from "@/lib/monid";
import { matchTrustedStore } from "@/lib/stores";
import type {
  RoomPinItem,
  ScanMode,
  ScanResult,
  ScannedRoomItem,
  StoreProduct,
} from "@/lib/types";
import {
  extractRoomVision,
  MAX_IMAGE_DATA_URL_CHARACTERS,
  parseImageDataUrl,
} from "@/lib/vision";

export const runtime = "nodejs";
export const maxDuration = 60;

const SCAN_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_SCAN_CACHE_ENTRIES = 20;
const scanCache = new Map<string, { expiresAt: number; result: ScanResult }>();

function getScanCacheKey(imageDataUrl: string, mode: ScanMode): string {
  const hash = createHash("sha256").update(imageDataUrl).digest("hex");
  return `${mode}:${hash}`;
}

function readScanCache(key: string): ScanResult | null {
  const entry = scanCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    scanCache.delete(key);
    return null;
  }
  return entry.result;
}

function writeScanCache(key: string, result: ScanResult): void {
  if (scanCache.size >= MAX_SCAN_CACHE_ENTRIES) {
    const oldestKey = scanCache.keys().next().value;
    if (oldestKey) scanCache.delete(oldestKey);
  }
  scanCache.set(key, { expiresAt: Date.now() + SCAN_CACHE_TTL_MS, result });
}

const scanRequestSchema = z
  .object({
    imageDataUrl: z.string().min(1),
    mode: z.enum(["balanced", "budget", "designer"]).optional().default("balanced"),
  })
  .strict();

function errorResponse(message: string, status: number): Response {
  return Response.json(
    { error: { message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function mergeOptions(...groups: StoreProduct[][]): StoreProduct[] {
  const seen = new Set<string>();
  const merged: StoreProduct[] = [];

  for (const group of groups) {
    for (const product of group) {
      if (seen.has(product.buyUrl)) continue;
      seen.add(product.buyUrl);
      merged.push(product);
    }
  }

  return merged;
}

async function sourceItem(
  item: RoomPinItem,
  mode: ScanMode,
  monid: MonidClient,
): Promise<ScannedRoomItem> {
  const [multiStoreResult, ikeaResult] = await Promise.allSettled([
    monid.searchMultiStore(item.searchQuery, mode, 6),
    monid.searchIkea(item.ikeaQuery, 3),
  ]);

  const multiStoreProducts = multiStoreResult.status === "fulfilled"
    ? multiStoreResult.value
    : [];
  const ikeaProducts = ikeaResult.status === "fulfilled" ? ikeaResult.value : [];
  const allOptions = rankProductsByVisualRelevance(
    mergeOptions(multiStoreProducts, ikeaProducts),
    item.searchQuery,
    mode,
    100,
  );

  return {
    ...item,
    primaryProduct: allOptions[0] ?? null,
    ikeaAlternative: ikeaProducts[0] ?? allOptions.find((product) => product.isIkea) ?? null,
    allOptions,
  };
}

export async function POST(request: Request): Promise<Response> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_DATA_URL_CHARACTERS + 4096) {
      return errorResponse("Image exceeds the 8 MiB limit", 413);
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON", 400);
  }

  const parsedBody = scanRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return errorResponse(
      parsedBody.error.issues[0]?.message ?? "Invalid scan request",
      400,
    );
  }

  const { imageDataUrl, mode } = parsedBody.data;
  if (imageDataUrl.length > MAX_IMAGE_DATA_URL_CHARACTERS) {
    return errorResponse("Image exceeds the 8 MiB limit", 413);
  }

  try {
    parseImageDataUrl(imageDataUrl);
  } catch (error) {
    return errorResponse(errorMessage(error), 400);
  }

  if (!process.env.THESYS_API_KEY?.trim()) {
    return errorResponse("THESYS_API_KEY is not configured on the server", 500);
  }
  if (!process.env.MONID_API_KEY?.trim()) {
    return errorResponse("MONID_API_KEY is not configured on the server", 500);
  }

  const cacheKey = getScanCacheKey(imageDataUrl, mode);
  const cachedResult = readScanCache(cacheKey);
  if (cachedResult) {
    return Response.json(cachedResult, {
      status: 200,
      headers: { "Cache-Control": "no-store", "X-Dovetail-Cache": "HIT" },
    });
  }

  try {
    const vision = await extractRoomVision(imageDataUrl, {
      abortSignal: request.signal,
    });
    const monid = createMonidClient({ abortSignal: request.signal });
    const monidStartedAt = Date.now();

    const settledItems = await Promise.allSettled(
      vision.items.map((item) => sourceItem(item, mode, monid)),
    );
    const items: ScannedRoomItem[] = settledItems.map((result, index) => {
      if (result.status === "fulfilled") return result.value;

      return {
        ...vision.items[index],
        primaryProduct: null,
        ikeaAlternative: null,
        allOptions: [],
      };
    });

    const trustedStores = new Set<string>();
    for (const item of items) {
      for (const product of item.allOptions) {
        if (!product.isTrustedStore) continue;
        const trustedStore = matchTrustedStore(product.storeName);
        trustedStores.add(
          trustedStore?.name ?? (product.isIkea ? "IKEA" : product.storeName),
        );
      }
    }

    const telemetry = monid.getTelemetry();
    const result: ScanResult = {
      roomStyle: vision.roomStyle,
      vibeSummary: vision.vibeSummary,
      colorPalette: vision.colorPalette,
      items,
      monidTelemetry: {
        totalCalls: telemetry.totalCalls,
        toolsUsed: telemetry.toolsUsed,
        trustedStoreCount: trustedStores.size,
        durationMs: Date.now() - monidStartedAt,
        estimatedCostUsd: telemetry.estimatedCostUsd,
      },
    };

    writeScanCache(cacheKey, result);

    return Response.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store", "X-Dovetail-Cache": "MISS" },
    });
  } catch (error) {
    return errorResponse(errorMessage(error), 502);
  }
}
