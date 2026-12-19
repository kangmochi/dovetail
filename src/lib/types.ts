export type EstimatedTier = "budget" | "mid" | "designer";
export type MatchType = "exact" | "similar" | "ikea_dupe";
export type ScanMode = "balanced" | "budget" | "designer";

export interface ColorSwatch {
  name: string;
  hex: string;
}

export interface RoomPinItem {
  pinNumber: number;
  name: string;
  category: string;
  material: string;
  color: string;
  searchQuery: string;
  ikeaQuery: string;
  x: number;
  y: number;
  estimatedTier: EstimatedTier;
}

export interface StoreProduct {
  title: string;
  storeName: string;
  priceUsd: number;
  originalCurrency: string;
  buyUrl: string;
  imageUrl?: string;
  isIkea: boolean;
  isTrustedStore: boolean;
  matchType: MatchType;
  monidTool: string;
}

export interface ScannedRoomItem extends RoomPinItem {
  primaryProduct: StoreProduct | null;
  ikeaAlternative: StoreProduct | null;
  allOptions: StoreProduct[];
}

export interface MonidTelemetry {
  totalCalls: number;
  toolsUsed: string[];
  trustedStoreCount: number;
  durationMs: number;
  estimatedCostUsd: number;
}

export interface VisionExtraction {
  roomStyle: string;
  vibeSummary: string;
  colorPalette: ColorSwatch[];
  items: RoomPinItem[];
}

export interface ScanResult {
  roomStyle: string;
  vibeSummary: string;
  colorPalette: ColorSwatch[];
  items: ScannedRoomItem[];
  monidTelemetry: MonidTelemetry;
}
