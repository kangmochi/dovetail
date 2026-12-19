"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, LoaderCircle, RotateCcw, X } from "lucide-react";
import {
  Renderer,
  type ActionEvent,
  type OpenUIError,
} from "@openuidev/react-lang";

import AnnotatedPhoto from "@/components/AnnotatedPhoto";
import MonidTelemetryBar from "@/components/MonidTelemetryBar";
import RoomUploader from "@/components/RoomUploader";
import {
  useRoomStudio,
  type StudioItem,
} from "@/components/RoomStudioContext";
import {
  ACTION_SELECTIONS_HEADER,
  decodeActionSelections,
  isVerifiedStoreProduct,
  mergeVerifiedProducts,
  readActionTelemetryHeaders,
  ROOM_FILTERS,
  type ActionSelectionPayload,
  type RoomFilter,
} from "@/lib/action-protocol";
import { dovetailLibrary } from "@/lib/dovetail-library";
import type { PointScanTelemetryDelta, ScanPointRequest } from "@/lib/point-scan";
import { scannedRoomItemSchema } from "@/lib/scan-result-schema";
import {
  DISPLAY_CURRENCIES,
  matchTrustedStore,
  type DisplayCurrency,
} from "@/lib/stores";
import { postForTextStream, stripOpenUIFences } from "@/lib/text-stream";
import type {
  MonidTelemetry,
  ScanMode,
  ScanResult,
  ScannedRoomItem,
  StoreProduct,
} from "@/lib/types";

interface ActiveRoom {
  imageDataUrl: string;
  result: ScanResult;
  mode: ScanMode;
  filter: RoomFilter;
}

function responseErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPositiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function readPositiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function isScanMode(value: unknown): value is ScanMode {
  return value === "balanced" || value === "budget" || value === "designer";
}

function isRoomFilter(value: unknown): value is RoomFilter {
  return typeof value === "string" && (ROOM_FILTERS as readonly string[]).includes(value);
}

function productForItem(item: ScannedRoomItem): StoreProduct | null {
  return item.primaryProduct ?? item.allOptions[0] ?? null;
}

function toStudioItems(scanResult: ScanResult): StudioItem[] {
  return scanResult.items.flatMap((item) => {
    const product = productForItem(item);
    return product ? [{
      pinNumber: item.pinNumber,
      name: product.title,
      storeName: product.storeName,
      priceUsd: product.priceUsd,
      buyUrl: product.buyUrl,
      ...(product.imageUrl ? { imageUrl: product.imageUrl } : {}),
    }] : [];
  });
}

function applySelections(
  room: ActiveRoom,
  payload: ActionSelectionPayload,
  mode: ScanMode,
  filter: RoomFilter,
): ActiveRoom {
  const selections = new Map(payload.selections.map((selection) => [
    selection.pinNumber,
    selection,
  ]));
  const items = room.result.items.map((item) => {
    const selection = selections.get(item.pinNumber);
    if (!selection) return item;

    const existingImageByUrl = new Map<string, string>();
    for (const candidate of [item.primaryProduct, item.ikeaAlternative, ...item.allOptions]) {
      if (candidate?.buyUrl && candidate.imageUrl) {
        existingImageByUrl.set(candidate.buyUrl, candidate.imageUrl);
      }
    }
    const hydrateImage = (product: StoreProduct | null): StoreProduct | null => {
      if (!product || product.imageUrl) return product;
      const savedImage = existingImageByUrl.get(product.buyUrl);
      return savedImage ? { ...product, imageUrl: savedImage } : product;
    };

    const hydratedPrimary = hydrateImage(selection.primaryProduct);
    const hydratedIkea = hydrateImage(selection.ikeaAlternative);
    const allOptions = mergeVerifiedProducts(
      item.allOptions,
      [hydratedPrimary, hydratedIkea],
    );

    return {
      ...item,
      primaryProduct: hydratedPrimary,
      ikeaAlternative: hydratedIkea,
      allOptions,
    };
  });

  return {
    ...room,
    mode,
    filter,
    result: {
      ...room.result,
      items,
      monidTelemetry: {
        ...room.result.monidTelemetry,
        trustedStoreCount: payload.trustedStoreCount,
      },
    },
  };
}

function replacementProduct(params: Record<string, unknown>): StoreProduct | null {
  const candidate = {
    title: params.title,
    storeName: params.storeName,
    priceUsd: params.priceUsd,
    originalCurrency: params.originalCurrency,
    buyUrl: params.buyUrl,
    imageUrl: params.imageUrl,
    isIkea: params.isIkea,
    isTrustedStore: params.isTrustedStore,
    matchType: params.matchType,
    monidTool: params.monidTool,
  };
  return isVerifiedStoreProduct(candidate) ? candidate : null;
}

function replaceRoomProduct(
  room: ActiveRoom,
  pinNumber: number,
  product: StoreProduct,
): { room: ActiveRoom; savingsUsd: number } | null {
  const item = room.result.items.find((candidate) => candidate.pinNumber === pinNumber);
  if (!item) return null;

  const previousPrice = productForItem(item)?.priceUsd ?? product.priceUsd;
  const updatedItem: ScannedRoomItem = {
    ...item,
    primaryProduct: product,
    ikeaAlternative: product.isIkea ? product : item.ikeaAlternative,
    allOptions: mergeVerifiedProducts(item.allOptions, [product]),
  };
  const savingsUsd = Math.max(
    0,
    Math.round((previousPrice - product.priceUsd) * 100) / 100,
  );

  return {
    savingsUsd,
    room: {
      ...room,
      result: {
        ...room.result,
        items: room.result.items.map((candidate) =>
          candidate.pinNumber === pinNumber ? updatedItem : candidate,
        ),
      },
    },
  };
}

function mergeTelemetryDelta(
  current: MonidTelemetry,
  delta: PointScanTelemetryDelta,
): MonidTelemetry {
  return {
    ...current,
    totalCalls: current.totalCalls + delta.totalCalls,
    toolsUsed: [...new Set([...current.toolsUsed, ...delta.toolsUsed])],
    durationMs: current.durationMs + delta.durationMs,
    estimatedCostUsd: Math.round(
      (current.estimatedCostUsd + delta.estimatedCostUsd) * 1_000_000,
    ) / 1_000_000,
  };
}

function parsePointTelemetryDelta(value: unknown): PointScanTelemetryDelta | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.totalCalls !== "number" ||
    !Number.isInteger(value.totalCalls) ||
    value.totalCalls < 0 ||
    typeof value.estimatedCostUsd !== "number" ||
    !Number.isFinite(value.estimatedCostUsd) ||
    value.estimatedCostUsd < 0 ||
    typeof value.durationMs !== "number" ||
    !Number.isFinite(value.durationMs) ||
    value.durationMs < 0 ||
    !Array.isArray(value.toolsUsed) ||
    !value.toolsUsed.every((tool) => typeof tool === "string" && tool.trim().length > 0)
  ) {
    return null;
  }

  return {
    totalCalls: value.totalCalls,
    toolsUsed: [...new Set(value.toolsUsed)],
    estimatedCostUsd: value.estimatedCostUsd,
    durationMs: value.durationMs,
  };
}

function countTrustedStores(items: ScannedRoomItem[]): number {
  const stores = new Set<string>();
  for (const item of items) {
    const products = mergeVerifiedProducts(
      item.allOptions,
      [item.primaryProduct, item.ikeaAlternative],
    );
    for (const product of products) {
      const trustedStore = matchTrustedStore(product.storeName);
      if (trustedStore) stores.add(trustedStore.name);
      else if (product.isIkea) stores.add("IKEA");
      else if (product.isTrustedStore) stores.add(product.storeName);
    }
  }
  return stores.size;
}

export default function HomePage() {
  const {
    currency,
    setCurrency,
    formatPrice,
    initializeItems,
    registerItem,
    reconcileItems,
    selectPin,
    clearRoom,
  } = useRoomStudio();
  const [activeRoom, setActiveRoomState] = useState<ActiveRoom | null>(null);
  const activeRoomRef = useRef<ActiveRoom | null>(null);
  const baseScanResultRef = useRef<ScanResult | null>(null);
  const boardSnapshotsRef = useRef<Map<string, { result: ScanResult; stream: string }>>(new Map());
  const [lastRoomStream, setLastRoomStream] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [streamedText, setStreamedText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [actionActivity, setActionActivity] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setActiveRoom = useCallback((room: ActiveRoom | null) => {
    activeRoomRef.current = room;
    setActiveRoomState(room);
  }, []);

  const updateActiveRoom = useCallback(
    (updater: (current: ActiveRoom) => ActiveRoom): ActiveRoom | null => {
      const current = activeRoomRef.current;
      if (!current) return null;
      const next = updater(current);
      activeRoomRef.current = next;
      setActiveRoomState(next);
      return next;
    },
    [],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToast(null), 4800);
  }, []);

  useEffect(() => () => {
    streamAbortRef.current?.abort();
    scanAbortRef.current?.abort();
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
  }, []);

  const accumulateTelemetry = useCallback((headers: Headers) => {
    const delta = readActionTelemetryHeaders(headers);
    if (
      delta.totalCalls === 0 &&
      delta.estimatedCostUsd === 0 &&
      delta.durationMs === 0 &&
      delta.toolsUsed.length === 0
    ) {
      return;
    }

    updateActiveRoom((current) => ({
      ...current,
      result: {
        ...current.result,
        monidTelemetry: {
          ...current.result.monidTelemetry,
          totalCalls: current.result.monidTelemetry.totalCalls + delta.totalCalls,
          toolsUsed: [...new Set([
            ...current.result.monidTelemetry.toolsUsed,
            ...delta.toolsUsed,
          ])],
          durationMs: current.result.monidTelemetry.durationMs + delta.durationMs,
          estimatedCostUsd: Math.round(
            (current.result.monidTelemetry.estimatedCostUsd + delta.estimatedCostUsd) * 1_000_000,
          ) / 1_000_000,
        },
      },
    }));
  }, [updateActiveRoom]);

  const startUiStream = useCallback(async (
    scanResult: ScanResult,
    mode: ScanMode,
    filter: RoomFilter,
  ): Promise<boolean> => {
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setStreamedText("");
    setStreamError(null);
    setActionActivity(null);
    setIsStreaming(true);

    try {
      const rawText = await postForTextStream("/api/ui-stream", {
        body: { scanResult, mode, filter },
        signal: controller.signal,
        onChunk: (text) => setStreamedText(text),
      });
      if (controller.signal.aborted) return false;
      const cleanText = stripOpenUIFences(rawText);
      if (!cleanText.trim()) throw new Error("OpenUI returned an empty room board");
      setStreamedText(cleanText);
      setLastRoomStream(cleanText);
      boardSnapshotsRef.current.set(`${mode}:${filter}`, { result: scanResult, stream: cleanText });
      return true;
    } catch (error) {
      if (!controller.signal.aborted) {
        setStreamedText("");
        setStreamError(responseErrorMessage(error));
      }
      return false;
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
        setIsStreaming(false);
      }
    }
  }, []);

  const handleScan = useCallback(async (imageDataUrl: string) => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    scanAbortRef.current?.abort();
    const scanController = new AbortController();
    scanAbortRef.current = scanController;
    setIsScanning(true);
    setIsStreaming(false);
    setScanError(null);
    setStreamError(null);
    setStreamedText("");
    setLastRoomStream("");
    setActionActivity(null);
    setActiveRoom(null);
    clearRoom();

    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl, mode: "balanced" }),
        signal: scanController.signal,
      });
      const payload = await response.json().catch(() => null) as
        | (ScanResult & { error?: { message?: string } })
        | { error?: { message?: string } }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error?.message ?? `Room scan failed (${response.status})`);
      }
      if (!payload || !("items" in payload) || !Array.isArray(payload.items) || !("monidTelemetry" in payload)) {
        throw new Error("Room scan returned an invalid response");
      }
      if (scanController.signal.aborted) return;

      const scanResult = payload as ScanResult;
      baseScanResultRef.current = scanResult;
      boardSnapshotsRef.current.clear();
      initializeItems(toStudioItems(scanResult));
      setActiveRoom({ imageDataUrl, result: scanResult, mode: "balanced", filter: "all" });
      void startUiStream(scanResult, "balanced", "all");
    } catch (error) {
      if (!scanController.signal.aborted) setScanError(responseErrorMessage(error));
    } finally {
      if (scanAbortRef.current === scanController) {
        scanAbortRef.current = null;
        setIsScanning(false);
      }
    }
  }, [clearRoom, initializeItems, setActiveRoom, startUiStream]);

  const handleReset = useCallback(() => {
    streamAbortRef.current?.abort();
    scanAbortRef.current?.abort();
    streamAbortRef.current = null;
    scanAbortRef.current = null;
    setActiveRoom(null);
    baseScanResultRef.current = null;
    boardSnapshotsRef.current.clear();
    setLastRoomStream("");
    setIsScanning(false);
    setIsStreaming(false);
    setScanError(null);
    setStreamError(null);
    setStreamedText("");
    setActionActivity(null);
    setToast(null);
    clearRoom();
  }, [clearRoom, setActiveRoom]);

  const handleLiveAction = useCallback(async (event: ActionEvent) => {
    const room = activeRoomRef.current;
    if (!room) return;
    const params = isRecord(event.params) ? event.params : {};

    if (event.type === "BACK_TO_ROOM") {
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      setIsStreaming(false);
      setActionActivity(null);
      setStreamError(null);
      if (lastRoomStream) setStreamedText(lastRoomStream);
      return;
    }

    if (event.type === "REPLACE_ITEM") {
      const pinNumber = readPositiveInteger(params.pinNumber);
      const product = replacementProduct(params);
      if (!pinNumber || !product) {
        showToast("This dupe is missing verified product data, so the room was not changed.");
        return;
      }

      const replacement = replaceRoomProduct(room, pinNumber, product);
      if (!replacement) {
        showToast(`Pin ${pinNumber} is no longer in this room.`);
        return;
      }

      setActiveRoom(replacement.room);
      baseScanResultRef.current = replacement.room.result;
      boardSnapshotsRef.current.clear();
      registerItem({
        pinNumber,
        name: product.title,
        storeName: product.storeName,
        priceUsd: product.priceUsd,
        buyUrl: product.buyUrl,
        ...(product.imageUrl ? { imageUrl: product.imageUrl } : {}),
      });
      showToast(
        `Swapped Pin ${String(pinNumber).padStart(2, "0")} to ${product.storeName} (Saved ${formatPrice(replacement.savingsUsd)})`,
      );
      void startUiStream(
        replacement.room.result,
        replacement.room.mode,
        replacement.room.filter,
      );
      return;
    }

    let requestBody: Record<string, unknown>;
    let activity: string;
    let nextMode = room.mode;
    let nextFilter = room.filter;
    let isModeChange = false;

    if (event.type === "FIND_DUPE") {
      const pinNumber = readPositiveInteger(params.pinNumber);
      const itemName = readNonEmptyString(params.itemName);
      const currentPriceUsd = readPositiveNumber(params.currentPriceUsd);
      if (!pinNumber || !itemName || !currentPriceUsd) {
        showToast("The dupe request was invalid. Please try again from the product card.");
        return;
      }
      requestBody = {
        type: "FIND_DUPE",
        scanResult: room.result,
        pinNumber,
        itemName,
        currentPriceUsd,
        mode: room.mode,
        filter: room.filter,
      };
      activity = "Monid hunting cheaper dupes across IKEA & trusted stores...";
    } else if (event.type === "CHANGE_MODE") {
      if (!isScanMode(params.tier) || !isRoomFilter(params.filter)) {
        showToast("The requested room mode was invalid.");
        return;
      }
      nextMode = params.tier;
      nextFilter = params.filter;

      const cacheKey = `${nextMode}:${nextFilter}`;
      const cachedSnapshot = boardSnapshotsRef.current.get(cacheKey);
      if (cachedSnapshot) {
        streamAbortRef.current?.abort();
        streamAbortRef.current = null;
        setIsStreaming(false);
        setActionActivity(null);
        setStreamError(null);
        const restoredRoom: ActiveRoom = {
          ...room,
          mode: nextMode,
          filter: nextFilter,
          result: {
            ...cachedSnapshot.result,
            monidTelemetry: {
              ...room.result.monidTelemetry,
              trustedStoreCount: cachedSnapshot.result.monidTelemetry.trustedStoreCount,
            },
          },
        };
        setActiveRoom(restoredRoom);
        reconcileItems(toStudioItems(restoredRoom.result));
        setLastRoomStream(cachedSnapshot.stream);
        setStreamedText(cachedSnapshot.stream);
        return;
      }

      isModeChange = true;
      requestBody = {
        type: "CHANGE_MODE",
        scanResult: baseScanResultRef.current ?? room.result,
        tier: nextMode,
        filter: nextFilter,
      };
      activity = nextFilter === "ikea_only"
        ? "Monid checking live IKEA availability for every room pin..."
        : `Monid re-sourcing the ${nextMode} edit across trusted stores...`;
    } else {
      showToast(`Unsupported room action: ${event.type}`);
      return;
    }

    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setStreamedText("");
    setStreamError(null);
    setActionActivity(activity);
    setIsStreaming(true);
    let selections: ActionSelectionPayload | null = null;

    try {
      const rawText = await postForTextStream("/api/action", {
        body: requestBody,
        signal: controller.signal,
        onChunk: (text) => setStreamedText(text),
        onResponse: (response) => {
          accumulateTelemetry(response.headers);
          if (isModeChange && response.ok) {
            selections = decodeActionSelections(response.headers.get(ACTION_SELECTIONS_HEADER));
          }
        },
      });
      if (controller.signal.aborted) return;
      const cleanText = stripOpenUIFences(rawText);
      if (!cleanText.trim()) throw new Error("OpenUI returned an empty action response");

      if (isModeChange) {
        const verifiedSelections = selections;
        if (!verifiedSelections) {
          throw new Error("The mode update did not include verified room state. Your previous board was restored.");
        }
        const updatedRoom = updateActiveRoom((current) =>
          applySelections(current, verifiedSelections, nextMode, nextFilter),
        );
        if (!updatedRoom) return;
        reconcileItems(toStudioItems(updatedRoom.result));
        setLastRoomStream(cleanText);
        boardSnapshotsRef.current.set(`${nextMode}:${nextFilter}`, {
          result: updatedRoom.result,
          stream: cleanText,
        });
      }

      setStreamedText(cleanText);
    } catch (error) {
      if (!controller.signal.aborted) {
        setStreamedText(lastRoomStream);
        setStreamError(responseErrorMessage(error));
      }
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
        setIsStreaming(false);
        setActionActivity(null);
      }
    }
  }, [
    accumulateTelemetry,
    formatPrice,
    lastRoomStream,
    reconcileItems,
    registerItem,
    setActiveRoom,
    showToast,
    startUiStream,
    updateActiveRoom,
  ]);

  const handleAction = useCallback((event: ActionEvent) => {
    void handleLiveAction(event);
  }, [handleLiveAction]);

  const handleQuickShopDupe = useCallback((
    pinNumber: number,
    itemName: string,
    currentPriceUsd: number,
  ) => {
    handleAction({
      type: "FIND_DUPE",
      params: { pinNumber, itemName, currentPriceUsd },
      humanFriendlyMessage: "Find cheaper dupe",
    });
  }, [handleAction]);

  const handleScanPoint = useCallback(async (
    request: ScanPointRequest,
  ): Promise<ScannedRoomItem> => {
    if (!activeRoomRef.current) throw new Error("Scan a room before picking a point");

    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setStreamError(null);
    setActionActivity("Monid sourcing the exact item at your selected point...");
    setIsStreaming(true);

    try {
      const response = await fetch("/api/scan-point", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message = isRecord(payload) && isRecord(payload.error) &&
          typeof payload.error.message === "string"
          ? payload.error.message
          : `Point scan failed (${response.status})`;
        throw new Error(message);
      }
      if (!isRecord(payload)) throw new Error("Point scan returned an invalid response");

      const parsedItem = scannedRoomItemSchema.safeParse(payload.item);
      const delta = parsePointTelemetryDelta(payload.monidTelemetryDelta);
      if (!parsedItem.success || !delta) {
        throw new Error("Point scan returned invalid item or telemetry data");
      }
      if (controller.signal.aborted) throw new Error("Point scan was canceled");

      const updatedRoom = updateActiveRoom((current) => {
        const pinNumber = Math.max(
          0,
          ...current.result.items.map((item) => item.pinNumber),
        ) + 1;
        const item: ScannedRoomItem = { ...parsedItem.data, pinNumber };
        const items = [...current.result.items, item];
        const telemetry = mergeTelemetryDelta(current.result.monidTelemetry, delta);

        return {
          ...current,
          result: {
            ...current.result,
            items,
            monidTelemetry: {
              ...telemetry,
              trustedStoreCount: countTrustedStores(items),
            },
          },
        };
      });
      if (!updatedRoom) throw new Error("The room changed before the point scan completed");

      const appendedItem = updatedRoom.result.items[updatedRoom.result.items.length - 1];
      if (baseScanResultRef.current) {
        baseScanResultRef.current = {
          ...baseScanResultRef.current,
          items: [...baseScanResultRef.current.items, appendedItem],
          monidTelemetry: updatedRoom.result.monidTelemetry,
        };
      }
      boardSnapshotsRef.current.clear();
      reconcileItems(toStudioItems(updatedRoom.result));
      selectPin(appendedItem.pinNumber);
      void startUiStream(updatedRoom.result, updatedRoom.mode, updatedRoom.filter);
      return appendedItem;
    } catch (error) {
      if (!controller.signal.aborted) setStreamError(responseErrorMessage(error));
      throw error;
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
        setIsStreaming(false);
        setActionActivity(null);
      }
    }
  }, [reconcileItems, selectPin, startUiStream, updateActiveRoom]);

  const handleRendererError = useCallback((errors: OpenUIError[]) => {
    if (errors.length === 0) {
      setStreamError(null);
      return;
    }
    setStreamError(errors.map((error) => error.message).join(" "));
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      <header className="sticky top-0 z-40 border-b border-[#E7E2D8] bg-[#FAF8F5]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleReset}
            className="flex min-w-0 items-baseline gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]"
            aria-label="Dovetail home"
          >
            <span className="font-serif text-3xl font-normal tracking-[-0.04em]">Dovetail</span>
            <span className="hidden text-[9px] font-semibold uppercase tracking-[0.22em] text-[#8A8075] sm:inline">
              Anti-chat room studio
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <label className="relative block">
              <span className="sr-only">Display currency</span>
              <select
                value={currency}
                onChange={(event) => setCurrency(event.target.value as DisplayCurrency)}
                className="max-w-[112px] appearance-none rounded-full border border-[#DED7CB] bg-white py-2 pl-3 pr-8 text-xs font-semibold text-[#4E463E] outline-none transition-colors hover:border-[#B45309] focus:border-[#B45309] sm:max-w-none sm:pl-4 sm:pr-9"
              >
                {DISPLAY_CURRENCIES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.code} · {option.symbol}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#756C61] sm:right-3"
                aria-hidden="true"
              />
            </label>

            {activeRoom && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-2 rounded-full bg-[#1C1917] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B45309] sm:px-4"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Scan Another Room</span>
                <span className="sm:hidden">New scan</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        {!activeRoom ? (
          <>
            <RoomUploader onScan={handleScan} isScanning={isScanning} error={scanError} />
            {isScanning && (
              <div className="mx-auto -mt-6 max-w-3xl px-6 pb-16">
                <MonidTelemetryBar isScanning />
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto grid max-w-[1600px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
            <aside className="dovetail-scrollbar flex min-w-0 flex-col gap-4 lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-112px)] lg:self-start lg:overflow-y-auto lg:pr-1">
              <AnnotatedPhoto
                imageDataUrl={activeRoom.imageDataUrl}
                items={activeRoom.result.items}
                mode={activeRoom.mode}
                onFindDupe={handleQuickShopDupe}
                onScanPoint={handleScanPoint}
              />
              <MonidTelemetryBar
                isScanning={false}
                telemetry={activeRoom.result.monidTelemetry}
                activity={actionActivity}
                error={scanError}
              />
              <div className="hidden rounded-2xl border border-[#E7E2D8] bg-white/60 p-4 text-xs leading-5 text-[#756C61] lg:block">
                <span className="font-semibold text-[#2F5233]">Photo-pin sync is live.</span>{" "}
                Hover a card to find its pin, or click a numbered pin to jump to its product card.
              </div>
            </aside>

            <section className="min-w-0 lg:h-[calc(100vh-112px)] lg:overflow-y-auto lg:pr-2 dovetail-scrollbar">
              <div className="mb-4 flex items-end justify-between gap-4 px-1">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#B45309]">
                    Live OpenUI canvas
                  </p>
                  <h2 className="mt-1 font-serif text-3xl tracking-[-0.02em]">Your room, sourced</h2>
                </div>
                {isStreaming && (
                  <span className="inline-flex max-w-[210px] items-center gap-2 rounded-full bg-[#F1EBE2] px-3 py-1.5 text-[11px] text-[#6F675D]">
                    <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-[#B45309]" aria-hidden="true" />
                    <span className="truncate">{actionActivity ?? "Streaming board"}</span>
                  </span>
                )}
              </div>

              {streamError && (
                <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-[#E4B8A4] bg-[#FFF5F0] px-4 py-3 text-sm text-[#8C3B23]">
                  <span>{streamError}</span>
                  <button
                    type="button"
                    onClick={() => setStreamError(null)}
                    aria-label="Dismiss stream error"
                    className="shrink-0 rounded-full p-1 hover:bg-[#F3D8CC]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {streamedText ? (
                <Renderer
                  response={stripOpenUIFences(streamedText)}
                  library={dovetailLibrary}
                  isStreaming={isStreaming}
                  onAction={handleAction}
                  onError={handleRendererError}
                />
              ) : isStreaming ? (
                <div className="flex min-h-[360px] flex-col items-center justify-center rounded-[24px] border border-[#E7E2D8] bg-white p-8 text-center">
                  <LoaderCircle className="h-7 w-7 animate-spin text-[#B45309]" aria-hidden="true" />
                  <p className="mt-4 font-serif text-2xl">
                    {actionActivity ?? "Composing your room board…"}
                  </p>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-[#756C61]">
                    Verified products are being composed into OpenUI Lang. Existing room data stays cached while this stream runs.
                  </p>
                </div>
              ) : !streamError ? (
                <div className="rounded-[24px] border border-[#E7E2D8] bg-white p-8 text-sm text-[#756C61]">
                  Preparing the OpenUI stream…
                </div>
              ) : null}
            </section>
          </div>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="dovetail-toast-in fixed bottom-4 left-4 right-4 z-50 rounded-2xl bg-[#1C1917] px-4 py-3 text-white shadow-[0_18px_50px_rgba(28,25,23,0.25)] sm:bottom-5 sm:left-auto sm:right-5 sm:max-w-sm"
        >
          <div className="flex items-start gap-3">
            <p className="text-sm leading-5">{toast}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-full p-1 text-[#C8BFB4] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
