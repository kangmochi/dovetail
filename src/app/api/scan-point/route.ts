import "server-only";

import { z } from "zod";

import { mergeVerifiedProducts } from "@/lib/action-protocol";
import { createMonidClient, rankProductsByVisualRelevance } from "@/lib/monid";
import type { PointScanTelemetryDelta, ScanPointResponse } from "@/lib/point-scan";
import type { RoomPinItem, ScannedRoomItem } from "@/lib/types";
import {
  extractPointVision,
  MAX_IMAGE_DATA_URL_CHARACTERS,
  parseImageDataUrl,
} from "@/lib/vision";

export const runtime = "nodejs";
export const maxDuration = 60;

const scanPointRequestSchema = z.object({
  imageDataUrl: z.string().min(1),
  markedImageDataUrl: z.string().min(1),
  x: z.number().finite().min(0).max(100),
  y: z.number().finite().min(0).max(100),
  existingPinNumbers: z.array(z.number().int().positive()).max(50),
  existingItemNames: z.array(z.string().trim().min(1).max(200)).max(50),
  mode: z.enum(["balanced", "budget", "designer"]),
}).strict();

function errorResponse(message: string, status: number): Response {
  return Response.json(
    { error: { message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function POST(request: Request): Promise<Response> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    const maximumLength = MAX_IMAGE_DATA_URL_CHARACTERS * 2 + 64 * 1024;
    if (Number.isFinite(contentLength) && contentLength > maximumLength) {
      return errorResponse("Marked image pair exceeds the request size limit", 413);
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON", 400);
  }

  const parsedBody = scanPointRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return errorResponse(
      parsedBody.error.issues[0]?.message ?? "Invalid point scan request",
      400,
    );
  }

  const input = parsedBody.data;
  try {
    parseImageDataUrl(input.imageDataUrl);
    parseImageDataUrl(input.markedImageDataUrl);
  } catch (error) {
    return errorResponse(errorMessage(error), 400);
  }

  if (!process.env.THESYS_API_KEY?.trim()) {
    return errorResponse("THESYS_API_KEY is not configured on the server", 500);
  }
  if (!process.env.MONID_API_KEY?.trim()) {
    return errorResponse("MONID_API_KEY is not configured on the server", 500);
  }

  const monid = createMonidClient({ abortSignal: request.signal });

  try {
    const vision = await extractPointVision(input, { abortSignal: request.signal });
    const pinNumber = Math.max(0, ...input.existingPinNumbers) + 1;
    const pin: RoomPinItem = {
      ...vision,
      pinNumber,
      x: input.x,
      y: input.y,
    };

    const monidStartedAt = Date.now();
    const [multiStoreResult, ikeaResult] = await Promise.allSettled([
      monid.searchMultiStore(pin.searchQuery, input.mode, 6),
      monid.searchIkea(pin.ikeaQuery, 3),
    ]);
    const multiStoreProducts = multiStoreResult.status === "fulfilled"
      ? multiStoreResult.value
      : [];
    const ikeaProducts = ikeaResult.status === "fulfilled" ? ikeaResult.value : [];
    const allOptions = rankProductsByVisualRelevance(
      mergeVerifiedProducts(multiStoreProducts, ikeaProducts),
      pin.searchQuery,
      input.mode,
      100,
    );
    const item: ScannedRoomItem = {
      ...pin,
      primaryProduct: allOptions[0] ?? null,
      ikeaAlternative: ikeaProducts[0] ?? allOptions.find((product) => product.isIkea) ?? null,
      allOptions,
    };
    const telemetry = monid.getTelemetry();
    const monidTelemetryDelta: PointScanTelemetryDelta = {
      totalCalls: telemetry.totalCalls,
      toolsUsed: telemetry.toolsUsed,
      estimatedCostUsd: telemetry.estimatedCostUsd,
      durationMs: Date.now() - monidStartedAt,
    };
    const response: ScanPointResponse = { item, monidTelemetryDelta };

    return Response.json(response, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(errorMessage(error), 502);
  }
}
