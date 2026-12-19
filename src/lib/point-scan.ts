import type { ScanMode, ScannedRoomItem } from "./types";

export interface ScanPointRequest {
  imageDataUrl: string;
  markedImageDataUrl: string;
  x: number;
  y: number;
  existingPinNumbers: number[];
  existingItemNames: string[];
  mode: ScanMode;
}

export interface PointScanTelemetryDelta {
  totalCalls: number;
  toolsUsed: string[];
  estimatedCostUsd: number;
  durationMs: number;
}

export interface ScanPointResponse {
  item: ScannedRoomItem;
  monidTelemetryDelta: PointScanTelemetryDelta;
}
