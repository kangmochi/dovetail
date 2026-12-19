import "server-only";

import {
  isVerifiedStoreProduct,
  mergeVerifiedProducts,
  type RoomFilter,
} from "./action-protocol";
import { getDirectUrlGroup } from "./commerce";
import { scoreVisualRelevance, type MonidClient } from "./monid";
import { getStorePriority, matchTrustedStore } from "./stores";
import type { ScanMode, ScannedRoomItem, StoreProduct } from "./types";

function verifiedGroup(product: StoreProduct | null): StoreProduct[] {
  return product && isVerifiedStoreProduct(product) ? [product] : [];
}

function sanitizeItem(item: ScannedRoomItem): ScannedRoomItem {
  const allOptions = mergeVerifiedProducts(
    item.allOptions,
    verifiedGroup(item.primaryProduct),
    verifiedGroup(item.ikeaAlternative),
  );
  const primaryProduct = verifiedGroup(item.primaryProduct)[0] ?? allOptions[0] ?? null;
  const ikeaAlternative = verifiedGroup(item.ikeaAlternative).find((product) => product.isIkea)
    ?? allOptions.find((product) => product.isIkea)
    ?? null;

  return { ...item, primaryProduct, ikeaAlternative, allOptions };
}

async function safeSearch(search: Promise<StoreProduct[]>): Promise<StoreProduct[]> {
  try {
    return mergeVerifiedProducts(await search);
  } catch {
    return [];
  }
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function compareDupeProducts(query: string, left: StoreProduct, right: StoreProduct): number {
  return getDirectUrlGroup(left.buyUrl) - getDirectUrlGroup(right.buyUrl) ||
    left.priceUsd - right.priceUsd ||
    scoreVisualRelevance(query, right.title) - scoreVisualRelevance(query, left.title);
}

export async function sourceDupeAlternatives(
  monid: MonidClient,
  item: ScannedRoomItem,
  itemName: string,
  currentPriceUsd: number,
): Promise<StoreProduct[]> {
  const currentBuyUrl = item.primaryProduct?.buyUrl;
  const located = (await safeSearch(monid.findCheaperDupes(itemName, currentPriceUsd, false)))
    .filter((product) => product.buyUrl !== currentBuyUrl);
  const strictlyCheaper = located
    .filter((product) => product.priceUsd < currentPriceUsd)
    .sort((left, right) => compareDupeProducts(itemName, left, right));

  if (strictlyCheaper.length > 0) return strictlyCheaper.slice(0, 8);

  const fallbackCandidates = mergeVerifiedProducts(
    located,
    item.allOptions,
    verifiedGroup(item.ikeaAlternative),
  )
    .filter((product) => product.buyUrl !== currentBuyUrl)
    .sort((left, right) => compareDupeProducts(itemName, left, right));
  const bestIkea = verifiedGroup(item.ikeaAlternative).find(
    (product) => product.isIkea && product.buyUrl !== currentBuyUrl,
  );

  return mergeVerifiedProducts(
    verifiedGroup(bestIkea ?? null),
    fallbackCandidates.slice(0, 3),
  ).slice(0, 4);
}

function isTrustedProduct(product: StoreProduct): boolean {
  return product.isTrustedStore || product.isIkea || matchTrustedStore(product.storeName) !== null;
}

function isDesignerOrMidProduct(product: StoreProduct): boolean {
  const tier = matchTrustedStore(product.storeName)?.tier;
  return tier === "designer" || tier === "mid";
}

function rentFriendlyRank(item: ScannedRoomItem, product: StoreProduct): number {
  const text = `${product.title} ${item.category} ${item.searchQuery}`.toLowerCase();
  if (/\b(wall[- ]?mounted|mounted|hardwired|built[- ]?in|recessed)\b/.test(text)) return 2;
  if (/\b(freestanding|free[- ]standing|plug[- ]?in|portable|floor lamp|table lamp|tabletop)\b/.test(text)) {
    return 0;
  }
  return 1;
}

function compareProducts(
  item: ScannedRoomItem,
  tier: ScanMode,
  filter: RoomFilter,
  left: StoreProduct,
  right: StoreProduct,
): number {
  const directDifference = getDirectUrlGroup(left.buyUrl) - getDirectUrlGroup(right.buyUrl);
  if (directDifference !== 0) return directDifference;

  const relevanceDifference =
    scoreVisualRelevance(item.searchQuery, right.title) -
    scoreVisualRelevance(item.searchQuery, left.title);
  if (relevanceDifference !== 0) return relevanceDifference;

  if (filter === "rent_friendly") {
    const rentDifference = rentFriendlyRank(item, left) - rentFriendlyRank(item, right);
    if (rentDifference !== 0) return rentDifference;
  }

  if (tier === "budget") {
    const trustedDifference = Number(!isTrustedProduct(left)) - Number(!isTrustedProduct(right));
    if (trustedDifference !== 0) return trustedDifference;
  } else {
    const leftPriority = getStorePriority(left.storeName, tier) ?? 99;
    const rightPriority = getStorePriority(right.storeName, tier) ?? 99;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
  }

  return roundCurrency(left.priceUsd) - roundCurrency(right.priceUsd)
    || left.title.localeCompare(right.title);
}

async function resourceItem(
  monid: MonidClient,
  sourceItem: ScannedRoomItem,
  tier: ScanMode,
  filter: RoomFilter,
): Promise<ScannedRoomItem> {
  const item = sanitizeItem(sourceItem);
  const existing = mergeVerifiedProducts(
    item.allOptions,
    verifiedGroup(item.primaryProduct),
    verifiedGroup(item.ikeaAlternative),
  );

  if (filter === "ikea_only") {
    const existingIkea = existing.filter((product) => product.isIkea);
    const preferred = verifiedGroup(item.ikeaAlternative).find((product) => product.isIkea)
      ?? existingIkea[0]
      ?? null;
    const liveProducts = preferred
      ? []
      : await safeSearch(monid.searchIkea(item.ikeaQuery, 3));
    const allOptions = mergeVerifiedProducts(existingIkea, liveProducts)
      .filter((product) => product.isIkea);
    const primaryProduct = preferred ?? allOptions[0] ?? null;

    return {
      ...item,
      primaryProduct,
      ikeaAlternative: primaryProduct,
      allOptions,
    };
  }

  let liveProducts: StoreProduct[] = [];
  if (tier === "budget" && !existing.some(isTrustedProduct)) {
    liveProducts = await safeSearch(monid.searchMultiStore(item.searchQuery, "budget", 5));
  } else if (tier === "designer" && !existing.some(isDesignerOrMidProduct)) {
    liveProducts = await safeSearch(monid.searchMultiStore(item.searchQuery, "designer", 5));
  } else if (tier === "balanced" && !existing.some(isTrustedProduct)) {
    liveProducts = await safeSearch(monid.searchMultiStore(item.searchQuery, "balanced", 5));
  }

  const allOptions = mergeVerifiedProducts(existing, liveProducts);
  const primaryProduct = [...allOptions]
    .sort((left, right) => compareProducts(item, tier, filter, left, right))[0]
    ?? null;
  const ikeaAlternative = verifiedGroup(item.ikeaAlternative).find((product) => product.isIkea)
    ?? allOptions.find((product) => product.isIkea)
    ?? null;

  return { ...item, primaryProduct, ikeaAlternative, allOptions };
}

export async function resourceRoomItems(
  monid: MonidClient,
  items: ScannedRoomItem[],
  tier: ScanMode,
  filter: RoomFilter,
): Promise<ScannedRoomItem[]> {
  const settled = await Promise.allSettled(
    items.map((item) => resourceItem(monid, item, tier, filter)),
  );

  return settled.map((result, index) =>
    result.status === "fulfilled" ? result.value : sanitizeItem(items[index]),
  );
}

export function countTrustedStores(items: ScannedRoomItem[]): number {
  const stores = new Set<string>();
  for (const item of items) {
    const products = mergeVerifiedProducts(
      item.allOptions,
      verifiedGroup(item.primaryProduct),
      verifiedGroup(item.ikeaAlternative),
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
