import type { StoreProduct } from "./types";

export const ROOM_FILTERS = ["all", "ikea_only", "rent_friendly"] as const;
export type RoomFilter = (typeof ROOM_FILTERS)[number];

export const ACTION_SELECTIONS_HEADER = "X-Dovetail-Selections";
export const MONID_CALLS_HEADER = "X-Monid-Calls";
export const MONID_COST_HEADER = "X-Monid-Cost-Usd";
export const MONID_TOOLS_HEADER = "X-Monid-Tools";
export const MONID_DURATION_HEADER = "X-Monid-Duration-Ms";

export interface ActionSelection {
  pinNumber: number;
  primaryProduct: StoreProduct | null;
  ikeaAlternative: StoreProduct | null;
}

export interface ActionSelectionPayload {
  selections: ActionSelection[];
  trustedStoreCount: number;
}

export interface ActionTelemetryDelta {
  totalCalls: number;
  estimatedCostUsd: number;
  durationMs: number;
  toolsUsed: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function isVerifiedStoreProduct(value: unknown): value is StoreProduct {
  if (!isRecord(value)) return false;
  return (
    typeof value.title === "string" && value.title.trim().length > 0 &&
    typeof value.storeName === "string" && value.storeName.trim().length > 0 &&
    typeof value.priceUsd === "number" && Number.isFinite(value.priceUsd) && value.priceUsd >= 0 &&
    typeof value.originalCurrency === "string" && value.originalCurrency.trim().length > 0 &&
    isHttpsUrl(value.buyUrl) &&
    (value.imageUrl === undefined || isHttpsUrl(value.imageUrl)) &&
    typeof value.isIkea === "boolean" &&
    typeof value.isTrustedStore === "boolean" &&
    (value.matchType === "exact" || value.matchType === "similar" || value.matchType === "ikea_dupe") &&
    typeof value.monidTool === "string" && value.monidTool.trim().length > 0
  );
}

export function mergeVerifiedProducts(...groups: (StoreProduct | null | undefined)[][]): StoreProduct[] {
  const merged: StoreProduct[] = [];
  const seen = new Set<string>();

  for (const group of groups) {
    for (const product of group) {
      if (!isVerifiedStoreProduct(product) || seen.has(product.buyUrl)) continue;
      seen.add(product.buyUrl);
      merged.push(product);
    }
  }

  return merged;
}

export function encodeActionSelections(payload: ActionSelectionPayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeActionSelections(value: string | null): ActionSelectionPayload | null {
  if (!value) return null;

  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isRecord(parsed) || !Array.isArray(parsed.selections) || parsed.selections.length > 8) {
      return null;
    }
    if (
      typeof parsed.trustedStoreCount !== "number" ||
      !Number.isInteger(parsed.trustedStoreCount) ||
      parsed.trustedStoreCount < 0
    ) {
      return null;
    }

    const pins = new Set<number>();
    const selections: ActionSelection[] = [];
    for (const candidate of parsed.selections) {
      if (
        !isRecord(candidate) ||
        typeof candidate.pinNumber !== "number" ||
        !Number.isInteger(candidate.pinNumber) ||
        candidate.pinNumber <= 0 ||
        pins.has(candidate.pinNumber)
      ) {
        return null;
      }
      if (
        (candidate.primaryProduct !== null && !isVerifiedStoreProduct(candidate.primaryProduct)) ||
        (candidate.ikeaAlternative !== null && !isVerifiedStoreProduct(candidate.ikeaAlternative))
      ) {
        return null;
      }

      pins.add(candidate.pinNumber);
      selections.push({
        pinNumber: candidate.pinNumber,
        primaryProduct: candidate.primaryProduct,
        ikeaAlternative: candidate.ikeaAlternative,
      });
    }

    return { selections, trustedStoreCount: parsed.trustedStoreCount };
  } catch {
    return null;
  }
}

function readNonnegativeHeader(headers: Headers, name: string, integer = false): number {
  const value = Number(headers.get(name) ?? "0");
  if (!Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) return 0;
  return value;
}

export function readActionTelemetryHeaders(headers: Headers): ActionTelemetryDelta {
  const toolsUsed = (headers.get(MONID_TOOLS_HEADER) ?? "")
    .split(",")
    .map((tool) => tool.trim())
    .filter(Boolean);

  return {
    totalCalls: readNonnegativeHeader(headers, MONID_CALLS_HEADER, true),
    estimatedCostUsd: readNonnegativeHeader(headers, MONID_COST_HEADER),
    durationMs: readNonnegativeHeader(headers, MONID_DURATION_HEADER),
    toolsUsed: [...new Set(toolsUsed)],
  };
}
