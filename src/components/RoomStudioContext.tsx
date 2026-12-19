"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { DisplayCurrency } from "@/lib/stores";
import { useStudioCurrency } from "@/lib/studio-store";

export interface StudioItemDetails {
  name: string;
  storeName: string;
  priceUsd: number;
  buyUrl: string;
  imageUrl?: string;
}

export interface StudioItem extends StudioItemDetails {
  pinNumber: number;
}

interface RoomStudioContextValue {
  currency: DisplayCurrency;
  setCurrency: (currency: DisplayCurrency) => void;
  formatPrice: (usd: number) => string;
  convertPrice: (usd: number) => number;
  activePinNumber: number | null;
  setActivePinNumber: (pinNumber: number | null) => void;
  selectedPins: Set<number>;
  togglePin: (pinNumber: number) => void;
  selectPin: (pinNumber: number) => void;
  itemPricesByPin: Map<number, StudioItemDetails>;
  selectedItems: StudioItem[];
  selectedTotalUsd: number;
  initializeItems: (items: StudioItem[]) => void;
  registerItem: (item: StudioItem) => void;
  reconcileItems: (items: StudioItem[]) => void;
  clearRoom: () => void;
}

type RoomStudioContextState = Omit<
  RoomStudioContextValue,
  "currency" | "setCurrency" | "formatPrice" | "convertPrice"
>;

const RoomStudioContext = createContext<RoomStudioContextState | undefined>(undefined);

export function RoomStudioProvider({ children }: { children: ReactNode }) {
  const [activePinNumber, setActivePinNumber] = useState<number | null>(null);
  const [selectedPins, setSelectedPins] = useState<Set<number>>(new Set());
  const [itemPricesByPin, setItemPricesByPin] = useState<Map<number, StudioItemDetails>>(
    new Map(),
  );

  const togglePin = useCallback((pinNumber: number) => {
    setSelectedPins((current) => {
      const next = new Set(current);
      if (next.has(pinNumber)) next.delete(pinNumber);
      else next.add(pinNumber);
      return next;
    });
  }, []);

  const selectPin = useCallback((pinNumber: number) => {
    setSelectedPins((current) => new Set(current).add(pinNumber));
  }, []);

  const initializeItems = useCallback((items: StudioItem[]) => {
    setItemPricesByPin(new Map(items.map((item) => [
      item.pinNumber,
      {
        name: item.name,
        storeName: item.storeName,
        priceUsd: item.priceUsd,
        buyUrl: item.buyUrl,
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
      },
    ])));
    setSelectedPins(new Set(items.map((item) => item.pinNumber)));
    setActivePinNumber(null);
  }, []);

  const registerItem = useCallback((item: StudioItem) => {
    setItemPricesByPin((current) => {
      const existing = current.get(item.pinNumber);
      const preservedImageUrl = item.imageUrl || (existing?.buyUrl === item.buyUrl ? existing.imageUrl : undefined);
      const next = new Map(current);
      next.set(item.pinNumber, {
        name: item.name,
        storeName: item.storeName,
        priceUsd: item.priceUsd,
        buyUrl: item.buyUrl,
        ...(preservedImageUrl ? { imageUrl: preservedImageUrl } : {}),
      });
      return next;
    });
  }, []);

  const reconcileItems = useCallback((items: StudioItem[]) => {
    setItemPricesByPin((current) => {
      const nextItems = new Map(items.map((item) => {
        const existing = current.get(item.pinNumber);
        const preservedImageUrl = item.imageUrl || (existing?.buyUrl === item.buyUrl ? existing.imageUrl : undefined);
        return [
          item.pinNumber,
          {
            name: item.name,
            storeName: item.storeName,
            priceUsd: item.priceUsd,
            buyUrl: item.buyUrl,
            ...(preservedImageUrl ? { imageUrl: preservedImageUrl } : {}),
          },
        ] as const;
      }));
      return nextItems;
    });
    const validPins = new Set(items.map((item) => item.pinNumber));
    setSelectedPins((current) => new Set(
      [...current].filter((pinNumber) => validPins.has(pinNumber)),
    ));
    setActivePinNumber((current) =>
      current !== null && !validPins.has(current) ? null : current,
    );
  }, []);

  const clearRoom = useCallback(() => {
    setActivePinNumber(null);
    setSelectedPins(new Set());
    setItemPricesByPin(new Map());
  }, []);

  const selectedItems = useMemo(
    () => [...itemPricesByPin.entries()]
      .filter(([pinNumber]) => selectedPins.has(pinNumber))
      .map(([pinNumber, item]) => ({ pinNumber, ...item }))
      .sort((left, right) => left.pinNumber - right.pinNumber),
    [itemPricesByPin, selectedPins],
  );

  const selectedTotalUsd = useMemo(
    () => selectedItems.reduce((total, item) => total + item.priceUsd, 0),
    [selectedItems],
  );

  const value = useMemo<RoomStudioContextState>(() => ({
    activePinNumber,
    setActivePinNumber,
    selectedPins,
    togglePin,
    selectPin,
    itemPricesByPin,
    selectedItems,
    selectedTotalUsd,
    initializeItems,
    registerItem,
    reconcileItems,
    clearRoom,
  }), [
    activePinNumber,
    selectedPins,
    togglePin,
    selectPin,
    itemPricesByPin,
    selectedItems,
    selectedTotalUsd,
    initializeItems,
    registerItem,
    reconcileItems,
    clearRoom,
  ]);

  return <RoomStudioContext.Provider value={value}>{children}</RoomStudioContext.Provider>;
}

export function useRoomStudio(): RoomStudioContextValue {
  const context = useContext(RoomStudioContext);
  const studioCurrency = useStudioCurrency();
  if (!context) throw new Error("useRoomStudio must be used inside RoomStudioProvider");
  return { ...context, ...studioCurrency };
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to the selection-based copy path when permission is denied.
    }
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.select();
  const copied = document.execCommand("copy");
  textArea.remove();

  if (!copied) throw new Error("Clipboard access is unavailable");
}
