import "server-only";

import { getDirectUrlGroup, isGoogleShoppingUrl } from "./commerce";
import { CURRENCY_RATES_FROM_USD, getStorePriority, matchTrustedStore } from "./stores";
import type { DisplayCurrency } from "./stores";
import type { MatchType, ScanMode, StoreProduct } from "./types";

const API_BASE_URL = "https://api.monid.ai";
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_LIMIT = 6;
const IKEA_TOOL = "litescrape:/ikea/search";
const GOOGLE_SHOPPING_TOOL = "everyinfra:/google_shopping/search";
const MERCHANT_URL_TOOL = "litescrape:/google/shopping-merchant-urls";

type UnknownRecord = Record<string, unknown>;

type MonidClientTelemetry = {
  totalCalls: number;
  toolsUsed: string[];
  estimatedCostUsd: number;
};

export type { MonidClientTelemetry };

export interface MonidClient {
  searchIkea(query: string, limit?: number): Promise<StoreProduct[]>;
  searchMultiStore(query: string, mode: ScanMode, limit?: number): Promise<StoreProduct[]>;
  findCheaperDupes(itemName: string, maxPriceUsd: number, ikeaOnly?: boolean): Promise<StoreProduct[]>;
  getTelemetry(): MonidClientTelemetry;
}

interface DirectRetailerConfig {
  endpoint: string;
  storeName: string;
  tool: string;
  queryParam: string;
  rowKeys: readonly string[];
  additionalQueryParams?: Record<string, string>;
}

interface GoogleOffer {
  product: StoreProduct;
  offerId: string | null;
}

const IKEA_CONFIG: DirectRetailerConfig = {
  endpoint: "/ikea/search",
  storeName: "IKEA",
  tool: IKEA_TOOL,
  queryParam: "query",
  rowKeys: ["products"],
};

const DIRECT_RETAILER_CONFIGS: readonly DirectRetailerConfig[] = [
  {
    endpoint: "/target/search",
    storeName: "Target",
    tool: "litescrape:/target/search",
    queryParam: "query",
    rowKeys: ["products"],
  },
  {
    endpoint: "/amazon/search",
    storeName: "Amazon",
    tool: "litescrape:/amazon/search",
    queryParam: "k",
    rowKeys: ["organic_results", "products", "results"],
    additionalQueryParams: { amazon_domain: "amazon.com", language: "en_US" },
  },
];

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readHttpsUrl(value: unknown): string | undefined {
  const candidate = readString(value);
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" && url.hostname ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function readMoney(value: unknown): { amount: number; currency: string } | null {
  if (isRecord(value)) {
    const amount = readNumber(value.amount) ?? readNumber(value.value);
    const currency = readString(value.currency) ?? "USD";
    return amount !== undefined && amount >= 0 ? { amount, currency } : null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? { amount: value, currency: "USD" } : null;
  }
  if (typeof value !== "string") return null;

  const match = value.replace(/,/g, "").match(/\d+(?:\.\d{1,2})?/);
  if (!match) return null;
  const amount = Number(match[0]);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const currency = value.includes("€") ? "EUR" : value.includes("£") ? "GBP" : "USD";
  return { amount, currency };
}

function normalizeQuery(query: string): string {
  const normalized = query.trim();
  if (!normalized) throw new Error("Monid search query is required");
  if (normalized.length > 500) throw new Error("Monid search query exceeds 500 characters");
  return normalized;
}

function requireMonidApiKey(): string {
  const apiKey = process.env.MONID_API_KEY?.trim();
  if (!apiKey) throw new Error("MONID_API_KEY is missing from the server environment");
  return apiKey;
}

function normalizeLimit(limit: number | undefined, maximum: number): number {
  const value = limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("Monid result limit must be a positive integer");
  }
  return Math.min(value, maximum);
}

function convertToUsd(amount: number, currency: string, roundToCents = true): number | null {
  const normalizedCurrency = currency.trim().toUpperCase() as DisplayCurrency;
  const rate = CURRENCY_RATES_FROM_USD[normalizedCurrency];
  if (!rate || !Number.isFinite(amount) || amount < 0) return null;
  const usd = amount / rate;
  return roundToCents ? Math.round(usd * 100) / 100 : usd;
}

function outputRows(payload: unknown, keys: readonly string[]): UnknownRecord[] {
  const output = isRecord(payload) && isRecord(payload.output) ? payload.output : payload;
  if (!isRecord(output)) return [];
  for (const key of keys) {
    const rows = output[key];
    if (Array.isArray(rows)) return rows.filter(isRecord);
  }
  return [];
}

function isIkeaUrl(buyUrl: string): boolean {
  try {
    const hostname = new URL(buyUrl).hostname.toLowerCase();
    return hostname === "ikea.com" || hostname.endsWith(".ikea.com");
  } catch {
    return false;
  }
}

const MATCH_STOP_WORDS = new Set([
  "a", "an", "and", "by", "for", "in", "of", "the", "with", "modern", "product",
]);

const TOKEN_ALIASES: Record<string, string> = {
  chairs: "chair",
  sofas: "sofa",
  couches: "couch",
  tables: "table",
  desks: "desk",
  lamps: "lamp",
  lights: "light",
  shelves: "shelf",
  beds: "bed",
  ottomans: "ottoman",
  stools: "stool",
  benches: "bench",
  consoles: "console",
  dressers: "dresser",
  mirrors: "mirror",
  vases: "vase",
  three: "3",
  two: "2",
  four: "4",
};

function normalizeText(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}

function searchTokens(value: string): Set<string> {
  return new Set(
    normalizeText(value)
      .split(/\s+/)
      .filter((token) => (token.length > 1 || /^\d$/.test(token)) && !MATCH_STOP_WORDS.has(token))
      .map((token) => TOKEN_ALIASES[token] ?? token),
  );
}

const COLOR_FAMILIES: Record<string, string> = {
  beige: "neutral-light",
  cream: "neutral-light",
  oatmeal: "neutral-light",
  ivory: "neutral-light",
  ecru: "neutral-light",
  natural: "neutral-light",
  white: "white",
  black: "black",
  brown: "brown",
  walnut: "brown",
  chestnut: "brown",
  cognac: "brown",
  gray: "gray",
  grey: "gray",
  blue: "blue",
  navy: "blue",
  green: "green",
  sage: "green",
  olive: "green",
  teal: "green",
  orange: "orange",
  terracotta: "orange",
  rust: "orange",
  yellow: "yellow",
  mustard: "yellow",
  red: "red",
  pink: "pink",
  purple: "purple",
};

const MATERIAL_SCORE_TOKENS = new Set([
  "oak", "walnut", "wood", "wooden", "fabric", "linen", "cotton", "leather", "velvet",
  "boucle", "rattan", "cane", "metal", "brass", "chrome", "glass", "marble", "ceramic",
  "wool", "jute", "polyester", "pu", "upholstered",
]);

const MATERIAL_FAMILIES: Record<string, string> = {
  oak: "oak",
  walnut: "walnut",
  leather: "leather",
  pu: "leather",
  linen: "linen",
  cotton: "linen",
  velvet: "velvet",
  boucle: "boucle",
  rattan: "rattan",
  cane: "rattan",
  brass: "metal",
  chrome: "metal",
  glass: "glass",
  marble: "marble",
};

const CATEGORY_TOKENS = new Set([
  "chair", "sofa", "couch", "table", "desk", "lamp", "light", "lighting", "rug", "shelf",
  "shelving", "storage", "bed", "ottoman", "stool", "bench", "console", "dresser", "mirror",
  "vase", "decor",
]);

const SILHOUETTE_TOKENS = new Set([
  "track", "arm", "armless", "mid", "century", "contemporary", "scandinavian", "scandi",
  "japandi", "curved", "round", "square", "rectangular", "tapered", "spindle", "splayed",
  "barrel", "tufted", "channel", "seater", "loveseat", "sectional", "accent", "lounge",
]);

function familyTokens(tokens: Set<string>, families: Record<string, string>): Set<string> {
  return new Set([...tokens].map((token) => families[token]).filter(Boolean));
}

function setsIntersect(left: Set<string>, right: Set<string>): boolean {
  return [...left].some((value) => right.has(value));
}

export function scoreVisualRelevance(query: string, title: string): number {
  const normalizedQuery = normalizeText(query);
  const normalizedTitle = normalizeText(title);
  const queryTokens = searchTokens(query);
  const titleTokens = searchTokens(title);
  let score = 0;

  for (const token of queryTokens) {
    if (!titleTokens.has(token)) continue;
    if (COLOR_FAMILIES[token]) score += 4;
    else if (MATERIAL_SCORE_TOKENS.has(token)) score += 3;
    else if (CATEGORY_TOKENS.has(token)) score += 3;
    else if (SILHOUETTE_TOKENS.has(token)) score += 2;
    else score += 1;
  }

  if (normalizedQuery && normalizedTitle &&
    (normalizedTitle.includes(normalizedQuery) || normalizedQuery.includes(normalizedTitle))) {
    score += 6;
  }

  const queryColors = familyTokens(queryTokens, COLOR_FAMILIES);
  const titleColors = familyTokens(titleTokens, COLOR_FAMILIES);
  if (queryColors.size && titleColors.size && !setsIntersect(queryColors, titleColors)) score -= 6;

  const queryMaterials = familyTokens(queryTokens, MATERIAL_FAMILIES);
  const titleMaterials = familyTokens(titleTokens, MATERIAL_FAMILIES);
  if (queryMaterials.size && titleMaterials.size && !setsIntersect(queryMaterials, titleMaterials)) {
    score -= 3;
  }

  const queryCategories = new Set([...queryTokens].filter((token) => CATEGORY_TOKENS.has(token)));
  const titleCategories = new Set([...titleTokens].filter((token) => CATEGORY_TOKENS.has(token)));
  if (queryCategories.size && titleCategories.size && !setsIntersect(queryCategories, titleCategories)) {
    score -= 8;
  }

  return Math.max(0, score);
}

function getMatchType(query: string, title: string, isIkea: boolean): MatchType {
  if (isIkea) return "ikea_dupe";
  const normalizedQuery = normalizeText(query);
  const normalizedTitle = normalizeText(title);
  if (normalizedTitle.includes(normalizedQuery) || normalizedQuery.includes(normalizedTitle)) {
    return "exact";
  }
  return scoreVisualRelevance(query, title) >= 10 ? "exact" : "similar";
}

function dedupeProducts(products: StoreProduct[]): StoreProduct[] {
  const seen = new Set<string>();
  return products.filter((product) => {
    if (seen.has(product.buyUrl)) return false;
    seen.add(product.buyUrl);
    return true;
  });
}

export function rankProductsByVisualRelevance(
  products: StoreProduct[],
  query: string,
  mode: ScanMode,
  limit?: number,
): StoreProduct[] {
  const normalizedLimit = normalizeLimit(limit, 100);
  return dedupeProducts(products)
    .map((product, index) => ({
      product,
      index,
      directGroup: getDirectUrlGroup(product.buyUrl),
      hasImage: product.imageUrl ? 1 : 0,
      relevance: scoreVisualRelevance(query, product.title),
      storePriority: getStorePriority(product.storeName, mode) ?? 99,
    }))
    .sort((left, right) =>
      left.directGroup - right.directGroup ||
      (right.relevance + right.hasImage * 0.35) - (left.relevance + left.hasImage * 0.35) ||
      left.storePriority - right.storePriority ||
      right.hasImage - left.hasImage ||
      left.index - right.index,
    )
    .slice(0, normalizedLimit)
    .map(({ product }) => product);
}

function parseRetailerProducts(
  payload: unknown,
  query: string,
  mode: ScanMode,
  limit: number | undefined,
  config: DirectRetailerConfig,
): StoreProduct[] {
  const normalizedQuery = normalizeQuery(query);
  const products: StoreProduct[] = [];

  for (const row of outputRows(payload, config.rowKeys)) {
    const title = readString(row.title);
    const buyUrl = readHttpsUrl(row.url) ?? readHttpsUrl(row.link);
    const money = readMoney(row.price);
    if (!title || !buyUrl || !money) continue;
    const priceUsd = convertToUsd(money.amount, money.currency);
    if (priceUsd === null) continue;

    const images = Array.isArray(row.images)
      ? row.images
          .map((entry) => {
            if (typeof entry === "string") return readHttpsUrl(entry);
            if (isRecord(entry)) {
              return readHttpsUrl(entry.url) ?? readHttpsUrl(entry.link) ?? readHttpsUrl(entry.src) ?? readHttpsUrl(entry.image);
            }
            return undefined;
          })
          .filter((url): url is string => Boolean(url))
      : [];
    const nestedMainImage = isRecord(row.main_image) ? readHttpsUrl(row.main_image.link) ?? readHttpsUrl(row.main_image.url) : undefined;
    const nestedImage = isRecord(row.image) ? readHttpsUrl(row.image.url) ?? readHttpsUrl(row.image.link) : undefined;
    const imageUrl =
      readHttpsUrl(row.image) ??
      nestedImage ??
      nestedMainImage ??
      readHttpsUrl(row.imageUrl) ??
      readHttpsUrl(row.image_url) ??
      readHttpsUrl(row.mainImageUrl) ??
      readHttpsUrl(row.thumbnail) ??
      readHttpsUrl(row.thumbnail_url) ??
      readHttpsUrl(row.img) ??
      readHttpsUrl(row.photo) ??
      images[0];
    const isIkea = config.storeName === "IKEA" || isIkeaUrl(buyUrl);
    const trustedStore = matchTrustedStore(config.storeName);

    products.push({
      title,
      storeName: config.storeName,
      priceUsd,
      originalCurrency: money.currency.toUpperCase(),
      buyUrl,
      ...(imageUrl ? { imageUrl } : {}),
      isIkea,
      isTrustedStore: Boolean(trustedStore) || isIkea,
      matchType: getMatchType(normalizedQuery, title, isIkea),
      monidTool: config.tool,
    });
  }

  return rankProductsByVisualRelevance(products, normalizedQuery, mode, limit);
}

export function parseIkeaProducts(payload: unknown, query: string, limit?: number): StoreProduct[] {
  return parseRetailerProducts(payload, query, "balanced", limit, IKEA_CONFIG);
}

function readOfferId(row: UnknownRecord, buyUrl: string): string | null {
  const direct = readString(row.headline_offer_docid) ?? readString(row.offer_id);
  if (direct && /^\d{1,20}$/.test(direct)) return direct;
  const match = buyUrl.match(/headlineOfferDocid(?:%3A|:)(\d{1,20})/i);
  return match?.[1] ?? null;
}

function parseGoogleOffers(payload: unknown, query: string): GoogleOffer[] {
  const normalizedQuery = normalizeQuery(query);
  const offers: GoogleOffer[] = [];

  for (const row of outputRows(payload, ["results"])) {
    const title = readString(row.title);
    const buyUrl = readHttpsUrl(row.url);
    const money = readMoney(row.price);
    if (!title || !buyUrl || !money) continue;
    const priceUsd = convertToUsd(money.amount, "USD");
    if (priceUsd === null) continue;

    const storeName = readString(row.merchant) ?? "Unknown merchant";
    const trustedStore = matchTrustedStore(storeName);
    const isIkea = trustedStore?.name === "IKEA" || isIkeaUrl(buyUrl);
    const imageUrl = readHttpsUrl(row.image_url) ?? readHttpsUrl(row.thumbnail) ?? readHttpsUrl(row.image);
    const product: StoreProduct = {
      title,
      storeName,
      priceUsd,
      originalCurrency: "USD",
      buyUrl,
      ...(imageUrl ? { imageUrl } : {}),
      isIkea,
      isTrustedStore: Boolean(trustedStore) || isIkea,
      matchType: getMatchType(normalizedQuery, title, isIkea),
      monidTool: GOOGLE_SHOPPING_TOOL,
    };
    offers.push({ product, offerId: readOfferId(row, buyUrl) });
  }

  return offers;
}

export function parseGoogleProducts(
  payload: unknown,
  query: string,
  mode: ScanMode,
  limit?: number,
): StoreProduct[] {
  const offers = parseGoogleOffers(payload, query);
  return rankProductsByVisualRelevance(offers.map((offer) => offer.product), query, mode, limit);
}

function parseMerchantUrlResolutions(payload: unknown): Map<string, string> {
  const resolutions = new Map<string, string>();
  for (const row of outputRows(payload, ["results"])) {
    const offerId = readString(row.headline_offer_docid);
    const merchantUrl = readHttpsUrl(row.merchant_url);
    const status = readString(row.status)?.toLowerCase();
    if (offerId && merchantUrl && (!status || status === "resolved")) {
      resolutions.set(offerId, merchantUrl);
    }
  }
  return resolutions;
}

async function fetchJson(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
  deadline: number,
  abortSignal: AbortSignal | undefined,
  apiKey: string,
): Promise<unknown> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("Monid call exceeded its 12-second deadline");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), remaining);
  const forwardAbort = () => controller.abort(abortSignal?.reason);
  abortSignal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    if (abortSignal?.aborted) throw abortSignal.reason;
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Monid HTTP ${response.status}: ${text.slice(0, 500)}`);
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error("Monid returned invalid JSON");
    }
  } catch (error) {
    if (abortSignal?.aborted) throw abortSignal.reason;
    if (controller.signal.aborted) throw new Error("Monid call exceeded its 12-second deadline");
    throw error;
  } finally {
    clearTimeout(timeout);
    abortSignal?.removeEventListener("abort", forwardAbort);
  }
}

function readRunId(payload: unknown): string | undefined {
  return isRecord(payload) ? readString(payload.runId) : undefined;
}

function readRunStatus(payload: unknown): string | undefined {
  return isRecord(payload) ? readString(payload.status)?.toUpperCase() : undefined;
}

function inferBilledUnits(payload: UnknownRecord): number {
  const billedUnits = readNumber(payload.billedUnits);
  if (billedUnits !== undefined && billedUnits >= 0) return billedUnits;
  const resultCount = readNumber(payload.resultCount);
  if (resultCount !== undefined && resultCount >= 0) return resultCount;
  const price = isRecord(payload.price) ? payload.price : null;
  if (readString(price?.type) === "PER_CALL") return 1;
  const output = isRecord(payload.output) ? payload.output : null;
  const results = Array.isArray(output?.results)
    ? output.results.length
    : Array.isArray(output?.products)
      ? output.products.length
      : 1;
  return Math.max(1, results);
}

function readCostUsd(payload: unknown): number {
  if (!isRecord(payload)) return 0;
  const cost = isRecord(payload.cost) ? payload.cost : null;
  const costAmount = readNumber(cost?.value);
  const costCurrency = readString(cost?.currency);
  if (costAmount !== undefined && costCurrency) {
    return convertToUsd(costAmount, costCurrency, false) ?? 0;
  }
  const price = isRecord(payload.price) ? payload.price : null;
  const amount = isRecord(price?.amount) ? readNumber(price.amount.value) : undefined;
  const currency = isRecord(price?.amount) ? readString(price.amount.currency) : undefined;
  if (amount === undefined || !currency) return 0;
  const estimated = amount * inferBilledUnits(payload);
  return convertToUsd(estimated, currency, false) ?? 0;
}

export function createMonidClient(options: { abortSignal?: AbortSignal } = {}): MonidClient {
  const apiKey = requireMonidApiKey();
  let totalCalls = 0;
  let estimatedCostUsd = 0;
  const toolsUsed = new Set<string>();

  async function waitForRun(runId: string, deadline: number): Promise<unknown> {
    const path = `/v1/runs/${encodeURIComponent(runId)}`;
    while (Date.now() < deadline) {
      const payload = await fetchJson(path, { method: "GET" }, deadline, options.abortSignal, apiKey);
      const status = readRunStatus(payload);
      if (status === "COMPLETED") return payload;
      if (status && ["FAILED", "CANCELED", "CANCELLED", "ERROR"].includes(status)) {
        throw new Error(`Monid run ${runId} ended with ${status}`);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Monid call exceeded its 12-second deadline");
  }

  async function runTool(provider: string, endpoint: string, input: UnknownRecord): Promise<unknown> {
    const tool = `${provider}:${endpoint}`;
    const deadline = Date.now() + DEFAULT_TIMEOUT_MS;
    toolsUsed.add(tool);
    try {
      let payload = await fetchJson("/v1/run", {
        method: "POST",
        body: { provider, endpoint, input },
      }, deadline, options.abortSignal, apiKey);
      const status = readRunStatus(payload);
      if (status === "RUNNING" || status === "PENDING" || status === "QUEUED") {
        const runId = readRunId(payload);
        if (!runId) throw new Error("Monid async response did not include a runId");
        payload = await waitForRun(runId, deadline);
      }
      if (readRunStatus(payload) !== "COMPLETED") {
        throw new Error(`Monid run for ${tool} did not complete`);
      }
      const providerResponse = isRecord(payload) && isRecord(payload.providerResponse)
        ? payload.providerResponse
        : null;
      const providerStatus = readNumber(providerResponse?.httpStatus);
      if (providerStatus !== undefined && providerStatus >= 400) {
        throw new Error(`Monid provider for ${tool} returned HTTP ${providerStatus}`);
      }
      estimatedCostUsd += readCostUsd(payload);
      return payload;
    } finally {
      totalCalls++;
    }
  }

  async function searchDirectRetailer(
    config: DirectRetailerConfig,
    query: string,
    mode: ScanMode,
  ): Promise<StoreProduct[]> {
    const payload = await runTool("litescrape", config.endpoint, {
      body: {},
      queryParams: {
        [config.queryParam]: query,
        ...config.additionalQueryParams,
        timeout: 10,
      },
      pathParams: {},
    });
    return parseRetailerProducts(payload, query, mode, 100, config);
  }

  async function searchIkea(query: string, limit?: number): Promise<StoreProduct[]> {
    const normalizedQuery = normalizeQuery(query);
    const normalizedLimit = normalizeLimit(limit, 50);
    const payload = await runTool("litescrape", "/ikea/search", {
      body: {},
      queryParams: { query: normalizedQuery, timeout: 10 },
      pathParams: {},
    });
    return parseIkeaProducts(payload, normalizedQuery, normalizedLimit);
  }

  async function resolveMerchantUrls(offers: GoogleOffer[]): Promise<StoreProduct[]> {
    const candidates = offers.filter(
      (offer) => offer.offerId && isGoogleShoppingUrl(offer.product.buyUrl),
    );
    if (candidates.length === 0) return offers.map((offer) => offer.product);

    try {
      const payload = await runTool("litescrape", "/google/shopping-merchant-urls", {
        body: {
          products: candidates.slice(0, 20).map((offer) => ({
            headline_offer_docid: offer.offerId,
            merchant: offer.product.storeName,
          })),
          gl: "us",
          hl: "en",
        },
        queryParams: { timeout: 15 },
        pathParams: {},
      });
      const resolutions = parseMerchantUrlResolutions(payload);
      return offers.map((offer) => {
        const merchantUrl = offer.offerId ? resolutions.get(offer.offerId) : undefined;
        if (!merchantUrl) return offer.product;
        return {
          ...offer.product,
          buyUrl: merchantUrl,
          isIkea: offer.product.isIkea || isIkeaUrl(merchantUrl),
          monidTool: MERCHANT_URL_TOOL,
        };
      });
    } catch {
      return offers.map((offer) => offer.product);
    }
  }

  async function searchMultiStore(query: string, mode: ScanMode, limit?: number): Promise<StoreProduct[]> {
    const normalizedQuery = normalizeQuery(query);
    const normalizedLimit = normalizeLimit(limit, 100);
    if (!["budget", "balanced", "designer"].includes(mode)) {
      throw new Error(`Unsupported Monid search mode: ${mode}`);
    }

    const googleSearch = runTool("everyinfra", "/google_shopping/search", {
      body: {
        keyword: normalizedQuery,
        limit: normalizedLimit,
        country: "us",
        language: "en",
      },
      queryParams: {},
      pathParams: {},
    }).then((payload) => parseGoogleOffers(payload, normalizedQuery));

    const directSearches = DIRECT_RETAILER_CONFIGS.map((config) =>
      searchDirectRetailer(config, normalizedQuery, mode),
    );
    const [googleResult, directResults] = await Promise.all([
      Promise.allSettled([googleSearch]).then(([result]) => result),
      Promise.allSettled(directSearches),
    ]);
    const allResults: PromiseSettledResult<unknown>[] = [googleResult, ...directResults];
    if (allResults.every((result) => result.status === "rejected")) {
      throw googleResult.status === "rejected"
        ? googleResult.reason
        : new Error("Monid search failed");
    }

    const directProducts = directResults.flatMap((result) =>
      result.status === "fulfilled" ? result.value : [],
    );
    const googleOffers = googleResult.status === "fulfilled" ? googleResult.value : [];
    const googleProducts = await resolveMerchantUrls(googleOffers);
    return rankProductsByVisualRelevance(
      [...directProducts, ...googleProducts],
      normalizedQuery,
      mode,
      normalizedLimit,
    );
  }

  async function findCheaperDupes(itemName: string, maxPriceUsd: number, ikeaOnly = false): Promise<StoreProduct[]> {
    const normalizedQuery = normalizeQuery(itemName);
    if (!Number.isFinite(maxPriceUsd) || maxPriceUsd <= 0) {
      throw new Error("maxPriceUsd must be a positive number");
    }
    const searches = ikeaOnly
      ? [searchIkea(normalizedQuery, 10)]
      : [searchMultiStore(normalizedQuery, "budget", 10), searchIkea(normalizedQuery, 10)];
    const results = await Promise.allSettled(searches);
    const products = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);

    return dedupeProducts(products)
      .filter((product) => product.priceUsd <= maxPriceUsd)
      .map((product, index) => ({ product, index }))
      .sort((left, right) =>
        getDirectUrlGroup(left.product.buyUrl) - getDirectUrlGroup(right.product.buyUrl) ||
        left.product.priceUsd - right.product.priceUsd ||
        scoreVisualRelevance(normalizedQuery, right.product.title) -
          scoreVisualRelevance(normalizedQuery, left.product.title) ||
        left.index - right.index,
      )
      .slice(0, 10)
      .map(({ product }) => product);
  }

  return {
    searchIkea,
    searchMultiStore,
    findCheaperDupes,
    getTelemetry: () => ({
      totalCalls,
      toolsUsed: [...toolsUsed],
      estimatedCostUsd: Math.round(estimatedCostUsd * 1_000_000) / 1_000_000,
    }),
  };
}

export async function searchIkea(query: string, limit?: number): Promise<StoreProduct[]> {
  return createMonidClient().searchIkea(query, limit);
}

export async function searchMultiStore(query: string, mode: ScanMode, limit?: number): Promise<StoreProduct[]> {
  return createMonidClient().searchMultiStore(query, mode, limit);
}

export async function findCheaperDupes(itemName: string, maxPriceUsd: number, ikeaOnly = false): Promise<StoreProduct[]> {
  return createMonidClient().findCheaperDupes(itemName, maxPriceUsd, ikeaOnly);
}
