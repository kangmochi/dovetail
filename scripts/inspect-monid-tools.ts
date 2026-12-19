import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const API_BASE_URL = "https://api.monid.ai";
const apiKey = process.env.MONID_API_KEY?.trim();

if (!apiKey) {
  throw new Error("MONID_API_KEY is missing from .env.local");
}

type UnknownRecord = Record<string, unknown>;

type MonidEndpoint = {
  provider: string;
  endpoint: string;
  displayName: string;
};

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function endpointKey(provider: string, endpoint: string): string {
  return `${provider}${endpoint}`;
}

function readEndpoints(payload: unknown): MonidEndpoint[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return [];

  return payload.items.flatMap((item) => {
    if (
      !isRecord(item) ||
      typeof item.provider !== "string" ||
      typeof item.endpoint !== "string"
    ) {
      return [];
    }

    return [{
      provider: item.provider,
      endpoint: item.endpoint,
      displayName: typeof item.displayName === "string" ? item.displayName : item.endpoint,
    }];
  });
}

async function post(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });

  const text = await response.text();
  console.log(`HTTP ${response.status} ${response.statusText} ${path}`);

  let payload: unknown = text;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    // Preserve a non-JSON response for inspection.
  }

  if (!response.ok) {
    throw new Error(`Monid request failed: ${text.slice(0, 2000)}`);
  }

  return payload;
}

async function get(path: string): Promise<unknown> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(12_000),
  });

  const text = await response.text();
  console.log(`HTTP ${response.status} ${response.statusText} ${path}`);

  let payload: unknown = text;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    // Preserve a non-JSON response for inspection.
  }

  if (!response.ok) {
    throw new Error(`Monid request failed: ${text.slice(0, 2000)}`);
  }

  return payload;
}

async function waitForRun(runId: string): Promise<unknown> {
  const deadline = Date.now() + 30_000;
  const path = `/v1/runs/${encodeURIComponent(runId)}`;

  while (Date.now() < deadline) {
    const payload = await get(path);
    const printable = isRecord(payload)
      ? Object.fromEntries(
          Object.entries(payload).filter(([key]) => !["caller", "owner", "tenantId"].includes(key)),
        )
      : payload;
    console.log(`Run status: ${JSON.stringify(printable, null, 2)}`);

    if (!isRecord(payload) || typeof payload.status !== "string") {
      throw new Error("Monid run status response was invalid");
    }

    if (payload.status === "COMPLETED") return payload;
    if (["FAILED", "CANCELED", "CANCELLED", "ERROR"].includes(payload.status)) {
      throw new Error(`Monid run ${runId} ended with ${payload.status}`);
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error(`Timed out waiting for Monid run ${runId}`);
}

async function runAuthorizedLiveCalls(): Promise<void> {
  const query = "mid century oak lounge chair";

  const run = async (label: string, body: unknown): Promise<void> => {
    console.log(`\n=== LIVE RUN ${label} (one authorized call) ===`);
    console.log(`Request: ${JSON.stringify(body)}`);
    let result = await post("/v1/run", body);
    console.log(`Response: ${JSON.stringify(result, null, 2)}`);

    if (isRecord(result) && result.status === "RUNNING" && typeof result.runId === "string") {
      result = await waitForRun(result.runId);
      console.log(`Final response: ${JSON.stringify(result, null, 2)}`);
    }
  };

  const results = await Promise.allSettled([
    run("litescrape /ikea/search", {
      provider: "litescrape",
      endpoint: "/ikea/search",
      input: {
        body: {},
        queryParams: { query, timeout: 10 },
        pathParams: {},
      },
    }),
    run("everyinfra /google_shopping/search", {
      provider: "everyinfra",
      endpoint: "/google_shopping/search",
      input: {
        body: { keyword: query, limit: 1, country: "us", language: "en" },
        queryParams: {},
        pathParams: {},
      },
    }),
  ]);

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      const label = index === 0 ? "IKEA" : "Google Shopping";
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
      console.error(`${label} live call failed: ${reason}`);
      process.exitCode = 1;
    }
  });
}

async function main(): Promise<void> {
  const pollArgument = process.argv.find((argument) => argument.startsWith("--poll-run="));
  if (pollArgument) {
    const runId = pollArgument.slice("--poll-run=".length).trim();
    if (!runId) throw new Error("--poll-run requires a runId");
    await waitForRun(runId);
    return;
  }

  const queries = [
    "ikea furniture product search",
    "google shopping product search price link",
    "bing shopping product search",
  ];
  const discovered = new Map<string, MonidEndpoint>();

  for (const q of queries) {
    console.log(`\n=== DISCOVER ${q} ===`);
    const result = await post("/v1/discover/endpoints", { q });
    const items = readEndpoints(result);

    for (const item of items) {
      discovered.set(endpointKey(item.provider, item.endpoint), item);
      console.log(`${item.provider} ${item.endpoint} | ${item.displayName}`);
    }
  }

  const targets = [
    { provider: "litescrape", endpoint: "/ikea/search" },
    { provider: "litescrape", endpoint: "/ikea/product" },
    { provider: "everyinfra", endpoint: "/google_shopping/search" },
    { provider: "litescrape", endpoint: "/bing/shopping" },
    { provider: "serpapi", endpoint: "/bing/shopping" },
  ];

  for (const target of targets) {
    const verified = discovered.get(endpointKey(target.provider, target.endpoint));
    if (!verified) {
      throw new Error(`Target was not verified by discovery: ${target.provider} ${target.endpoint}`);
    }

    console.log(`\n=== INSPECT ${target.provider} ${target.endpoint} ===`);
    const inspection = await post("/v1/inspect", target);
    console.log(JSON.stringify(inspection, null, 2));
  }

  if (process.argv.includes("--live")) {
    await runAuthorizedLiveCalls();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
