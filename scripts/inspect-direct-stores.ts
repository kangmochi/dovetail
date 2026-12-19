import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const API_BASE = "https://api.monid.ai";
const QUERIES = [
  "direct official retailer product URL wayfair west elm crate barrel article target amazon",
  "google product offers merchant direct product link",
  "bing shopping product merchant website url",
  "web search exa tavily google product search",
  "wayfair target amazon product details",
  "west elm cb2 crate barrel pottery barn article product search",
  "amazon product search",
  "muji anthropologie design within reach hay herman miller restoration hardware product search",
];

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/(authorization|api.?key|token|tenant|owner|caller)/i.test(key))
      .map(([key, entry]) => [key, sanitize(entry)]),
  );
}

function priceLabel(price: unknown): string {
  if (!isRecord(price)) return "unknown";
  const amount = isRecord(price.amount) ? price.amount : price;
  const value = isRecord(amount) ? amount.value : amount;
  const currency = isRecord(amount) ? amount.currency : undefined;
  return `${String(value ?? "?")} ${String(currency ?? price.type ?? "")}`.trim();
}

async function monidFetch(path: string, body: unknown): Promise<{ status: number; payload: unknown }> {
  const apiKey = process.env.MONID_API_KEY?.trim();
  if (!apiKey) throw new Error("MONID_API_KEY is missing; the script will not print or request its value");

  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text.slice(0, 500);
  }
  return { status: response.status, payload };
}

async function main(): Promise<void> {
  const tools = new Map<string, UnknownRecord>();

  for (const query of QUERIES) {
    const { status, payload } = await monidFetch("/v1/discover/endpoints", { q: query });
    console.log(`\nDISCOVER ${JSON.stringify(query)} → HTTP ${status}`);
    if (status !== 200 || !isRecord(payload) || !Array.isArray(payload.items)) {
      console.log(JSON.stringify(sanitize(payload), null, 2).slice(0, 1200));
      continue;
    }

    for (const candidate of payload.items.slice(0, 7)) {
      if (!isRecord(candidate)) continue;
      const provider = String(candidate.provider ?? "unknown");
      const endpoint = String(candidate.endpoint ?? "unknown");
      const id = `${provider}:${endpoint}`;
      if (!tools.has(id)) tools.set(id, candidate);
      console.log(`- ${id} | ${String(candidate.displayName ?? candidate.name ?? "")} | ${priceLabel(candidate.price)}`);
      console.log(`  ${String(candidate.displayDescription ?? candidate.description ?? "").slice(0, 240)}`);
    }
  }

  console.log(`\nINSPECT ${Math.min(tools.size, 12)} unique tools (free metadata calls)`);
  for (const [id] of [...tools.entries()].slice(0, 12)) {
    const separator = id.indexOf(":");
    const provider = id.slice(0, separator);
    const endpoint = id.slice(separator + 1);
    const { status, payload } = await monidFetch("/v1/inspect", { provider, endpoint });
    console.log(`\n${id} → HTTP ${status}`);
    console.log(JSON.stringify(sanitize(payload), null, 2).slice(0, 5000));
  }

  if (process.argv.includes("--live")) {
    // Run with: NODE_OPTIONS='--conditions=react-server' npx tsx scripts/inspect-direct-stores.ts --live
    const { createMonidClient } = await import("../src/lib/monid");
    const client = createMonidClient();
    const products = await client.searchMultiStore("mid century oak lounge chair", "balanced", 5);
    console.log("\nLIVE INTEGRATED DIRECT-STORE SEARCH");
    console.log(JSON.stringify({
      products: products.map((product) => ({
        title: product.title,
        storeName: product.storeName,
        priceUsd: product.priceUsd,
        buyUrl: product.buyUrl,
        monidTool: product.monidTool,
      })),
      telemetry: client.getTelemetry(),
    }, null, 2));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
