import { matchTrustedStore } from "./stores";

export const OFFICIAL_STORE_DOMAINS: Record<string, readonly string[]> = {
  IKEA: ["ikea.com"],
  Wayfair: ["wayfair.com", "wayfair.co.uk", "wayfair.de"],
  Amazon: ["amazon.com", "amazon.co.uk", "amazon.de"],
  Target: ["target.com"],
  "West Elm": ["westelm.com"],
  CB2: ["cb2.com"],
  "Crate & Barrel": ["crateandbarrel.com"],
  Article: ["article.com"],
  "Pottery Barn": ["potterybarn.com"],
  MUJI: ["muji.us", "muji.com"],
  Anthropologie: ["anthropologie.com"],
  "Design Within Reach": ["dwr.com"],
  HAY: ["hay.com"],
  "Herman Miller": ["hermanmiller.com"],
  "Restoration Hardware (RH)": ["rh.com"],
};

const ADDITIONAL_RETAILER_DOMAINS = new Set([
  "ebay.com",
  "chairish.com",
  "eamesoffice.com",
  "etsy.com",
  "walmart.com",
  "homedepot.com",
  "overstock.com",
  "houzz.com",
]);

const ALL_RETAILER_DOMAINS = new Set([
  ...Object.values(OFFICIAL_STORE_DOMAINS).flat(),
  ...ADDITIONAL_RETAILER_DOMAINS,
]);

export interface BuyLinkPresentation {
  label: string;
  hostname: string | null;
  isDirectRetailer: boolean;
  isGoogleShopping: boolean;
}

export function getUrlHostname(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

function hostnameMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function isOfficialRetailerUrl(value: string): boolean {
  const hostname = getUrlHostname(value);
  if (!hostname) return false;
  return [...ALL_RETAILER_DOMAINS].some((domain) => hostnameMatches(hostname, domain));
}

export function isGoogleShoppingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const googleHostname =
      hostname === "google.com" ||
      hostname.endsWith(".google.com") ||
      /^google\.[a-z.]+$/.test(hostname) ||
      /(^|\.)google\.[a-z]{2,}$/.test(hostname);
    if (!googleHostname) return false;

    return (
      hostname.startsWith("shopping.") ||
      url.pathname.startsWith("/shopping") ||
      url.searchParams.has("prds") ||
      url.searchParams.has("ibp") ||
      url.searchParams.get("udm") === "28"
    );
  } catch {
    return false;
  }
}

function isSearchEngineUrl(value: string): boolean {
  const hostname = getUrlHostname(value);
  if (!hostname) return false;
  return ["bing.com", "duckduckgo.com", "yahoo.com"].some(
    (domain) => hostnameMatches(hostname, domain),
  );
}

// Lower groups are stronger: official retailers, other direct sites, then search/comparison.
export function getDirectUrlGroup(value: string): number {
  if (isOfficialRetailerUrl(value)) return 0;
  if (isGoogleShoppingUrl(value) || isSearchEngineUrl(value)) return 2;
  return getUrlHostname(value) ? 1 : 3;
}

export function getBuyLinkPresentation(
  buyUrl: string | null | undefined,
  storeName: string | null | undefined,
): BuyLinkPresentation {
  const safeBuyUrl = typeof buyUrl === "string" ? buyUrl : "";
  const safeStoreName = typeof storeName === "string" && storeName.trim() ? storeName.trim() : "Store";
  const hostname = getUrlHostname(safeBuyUrl);
  if (isGoogleShoppingUrl(safeBuyUrl)) {
    return {
      label: "Compare via Google Shopping",
      hostname,
      isDirectRetailer: false,
      isGoogleShopping: true,
    };
  }
  if (isSearchEngineUrl(safeBuyUrl)) {
    return {
      label: `Compare via ${hostname ?? "search"}`,
      hostname,
      isDirectRetailer: false,
      isGoogleShopping: false,
    };
  }

  const trustedStore = matchTrustedStore(safeStoreName);
  if (trustedStore) {
    const expectedDomains = OFFICIAL_STORE_DOMAINS[trustedStore.name] ?? [];
    const matchesStore = hostname
      ? expectedDomains.some((domain) => hostnameMatches(hostname, domain))
      : false;
    if (matchesStore) {
      return { label: `Buy at ${safeStoreName}`, hostname, isDirectRetailer: true, isGoogleShopping: false };
    }
    return {
      label: hostname ? `View at ${hostname}` : `View at ${safeStoreName}`,
      hostname,
      isDirectRetailer: isOfficialRetailerUrl(safeBuyUrl),
      isGoogleShopping: false,
    };
  }

  if (isOfficialRetailerUrl(safeBuyUrl)) {
    return { label: `Buy at ${safeStoreName}`, hostname, isDirectRetailer: true, isGoogleShopping: false };
  }
  return {
    label: `View at ${safeStoreName}`,
    hostname,
    isDirectRetailer: Boolean(hostname),
    isGoogleShopping: false,
  };
}
