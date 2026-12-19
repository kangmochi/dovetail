"use client";

import { useCallback } from "react";
import { create } from "zustand";

import { CURRENCY_RATES_FROM_USD, type DisplayCurrency } from "./stores";

export const CURRENCY_PREFIXES: Record<DisplayCurrency, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  IDR: "Rp",
  CNY: "CN¥",
  KRW: "₩",
  JPY: "JP¥",
  AUD: "A$",
  SGD: "S$",
};

const ZERO_DECIMAL_CURRENCIES = new Set<DisplayCurrency>(["IDR", "KRW", "JPY"]);

interface StudioCurrencyState {
  currency: DisplayCurrency;
  setCurrency: (currency: DisplayCurrency) => void;
}

export const useStudioCurrencyStore = create<StudioCurrencyState>()((set) => ({
  currency: "USD",
  setCurrency: (currency) => set({ currency }),
}));

const formatters = new Map<DisplayCurrency, Intl.NumberFormat>();

function getFormatter(currency: DisplayCurrency): Intl.NumberFormat {
  const existing = formatters.get(currency);
  if (existing) return existing;

  const fractionDigits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;
  const formatter = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  formatters.set(currency, formatter);
  return formatter;
}

export function convertUsdToCurrency(usd: number, currency: DisplayCurrency): number {
  return usd * CURRENCY_RATES_FROM_USD[currency];
}

export function formatUsdInCurrency(usd: number, currency: DisplayCurrency): string {
  if (!Number.isFinite(usd)) return "—";
  const converted = convertUsdToCurrency(usd, currency);
  const sign = converted < 0 ? "-" : "";
  return `${sign}${CURRENCY_PREFIXES[currency]}${getFormatter(currency).format(Math.abs(converted))}`;
}

export function useStudioCurrency() {
  const currency = useStudioCurrencyStore((state) => state.currency);
  const setCurrency = useStudioCurrencyStore((state) => state.setCurrency);
  const convertPrice = useCallback(
    (usd: number) => convertUsdToCurrency(usd, currency),
    [currency],
  );
  const formatPrice = useCallback(
    (usd: number) => formatUsdInCurrency(usd, currency),
    [currency],
  );

  return { currency, setCurrency, convertPrice, formatPrice };
}
