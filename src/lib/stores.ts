import type { ScanMode } from "./types";

export type StoreTier = "budget" | "mid" | "designer";

export interface TrustedStore {
  name: string;
  tier: StoreTier;
  aliases: readonly string[];
}

export const STORE_TIERS = [
  {
    id: "budget",
    label: "Budget/Mass",
    storeNames: ["IKEA", "Wayfair", "Amazon", "Target"],
  },
  {
    id: "mid",
    label: "Mid-Range Modern",
    storeNames: [
      "West Elm",
      "CB2",
      "Crate & Barrel",
      "Article",
      "Pottery Barn",
      "MUJI",
      "Anthropologie",
    ],
  },
  {
    id: "designer",
    label: "Designer/High-End",
    storeNames: ["Design Within Reach", "HAY", "Herman Miller", "Restoration Hardware (RH)"],
  },
] as const satisfies readonly {
  id: StoreTier;
  label: string;
  storeNames: readonly string[];
}[];

export const TRUSTED_STORES: readonly TrustedStore[] = [
  { name: "IKEA", tier: "budget", aliases: ["IKEA"] },
  { name: "Wayfair", tier: "budget", aliases: ["Wayfair"] },
  { name: "Amazon", tier: "budget", aliases: ["Amazon"] },
  { name: "Target", tier: "budget", aliases: ["Target"] },
  { name: "West Elm", tier: "mid", aliases: ["West Elm", "WestElm"] },
  { name: "CB2", tier: "mid", aliases: ["CB2"] },
  { name: "Crate & Barrel", tier: "mid", aliases: ["Crate & Barrel", "Crate and Barrel"] },
  { name: "Article", tier: "mid", aliases: ["Article"] },
  { name: "Pottery Barn", tier: "mid", aliases: ["Pottery Barn"] },
  { name: "MUJI", tier: "mid", aliases: ["MUJI", "Muji"] },
  { name: "Anthropologie", tier: "mid", aliases: ["Anthropologie"] },
  {
    name: "Design Within Reach",
    tier: "designer",
    aliases: ["Design Within Reach", "DWR"],
  },
  { name: "HAY", tier: "designer", aliases: ["HAY"] },
  { name: "Herman Miller", tier: "designer", aliases: ["Herman Miller"] },
  {
    name: "Restoration Hardware (RH)",
    tier: "designer",
    aliases: ["Restoration Hardware", "Restoration Hardware (RH)", "RH"],
  },
];

export const MODE_STORE_PRIORITY: Record<ScanMode, readonly StoreTier[]> = {
  budget: ["budget", "mid", "designer"],
  balanced: ["mid", "budget", "designer"],
  designer: ["designer", "mid", "budget"],
};

// Static UI conversion estimates only; these are not live foreign-exchange rates.
export const DISPLAY_CURRENCIES = [
  { code: "USD", name: "US Dollar", symbol: "$", rateFromUsd: 1 },
  { code: "EUR", name: "Euro", symbol: "€", rateFromUsd: 0.92 },
  { code: "GBP", name: "British Pound", symbol: "£", rateFromUsd: 0.79 },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", rateFromUsd: 16_300 },
  { code: "CNY", name: "Chinese Yuan", symbol: "CN¥", rateFromUsd: 7.25 },
  { code: "KRW", name: "South Korean Won", symbol: "₩", rateFromUsd: 1_390 },
  { code: "JPY", name: "Japanese Yen", symbol: "JP¥", rateFromUsd: 155 },
  { code: "AUD", name: "Australian Dollar", symbol: "A$", rateFromUsd: 1.52 },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$", rateFromUsd: 1.34 },
] as const;

export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number]["code"];

export const CURRENCY_RATES_FROM_USD: Record<DisplayCurrency, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  IDR: 16_300,
  CNY: 7.25,
  KRW: 1_390,
  JPY: 155,
  AUD: 1.52,
  SGD: 1.34,
};

function normalizeStoreName(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function matchTrustedStore(value: string | null | undefined): TrustedStore | null {
  const normalized = normalizeStoreName(value);
  if (!normalized) return null;

  const padded = ` ${normalized} `;
  let bestMatch: { store: TrustedStore; aliasLength: number; exact: boolean } | null = null;

  for (const store of TRUSTED_STORES) {
    for (const alias of store.aliases) {
      const normalizedAlias = normalizeStoreName(alias);
      if (!normalizedAlias) continue;

      const exact = normalized === normalizedAlias;
      if (!exact && !padded.includes(` ${normalizedAlias} `)) continue;

      if (
        !bestMatch ||
        (exact && !bestMatch.exact) ||
        (exact === bestMatch.exact && normalizedAlias.length > bestMatch.aliasLength)
      ) {
        bestMatch = { store, aliasLength: normalizedAlias.length, exact };
      }
    }
  }

  return bestMatch?.store ?? null;
}

export function isTrustedStore(value: string): boolean {
  return matchTrustedStore(value) !== null;
}

export function getStorePriority(storeName: string, mode: ScanMode): number | null {
  const store = matchTrustedStore(storeName);
  if (!store) return null;

  const priority = MODE_STORE_PRIORITY[mode].indexOf(store.tier);
  return priority >= 0 ? priority : null;
}
