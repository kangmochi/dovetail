import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const DISCOVER_URL = "https://api.monid.ai/v1/discover/endpoints";
const QUERIES = [
  "google shopping product search furniture price link",
  "ikea furniture product search",
] as const;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstValue(record: UnknownRecord, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function display(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === undefined || value === null || value === "") return "—";
  return JSON.stringify(value) ?? "—";
}

function formatPrice(value: unknown): string {
  if (!isRecord(value)) return display(value);

  const amount = firstValue(value, ["amount", "price", "cost"]);
  const currency = firstValue(value, ["currency", "currencyCode"]);
  const type = firstValue(value, ["type", "pricingType", "model"]);

  if (amount !== undefined) {
    return [display(type), display(amount), display(currency)]
      .filter((part) => part !== "—")
      .join(" ");
  }

  return JSON.stringify(value) ?? "—";
}

function extractTools(payload: unknown): UnknownRecord[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];

  for (const key of ["tools", "results", "items"]) {
    const value = payload[key];
    if (Array.isArray(value)) return value.filter(isRecord);
  }

  const data = payload.data;
  if (isRecord(data) || Array.isArray(data)) return extractTools(data);

  return [];
}

function printTools(payload: unknown): void {
  const tools = extractTools(payload).slice(0, 5);

  if (tools.length === 0) {
    console.log("Top tools: none returned");
    const preview = JSON.stringify(payload) ?? String(payload);
    console.log(`Response preview: ${preview.slice(0, 1000)}`);
    return;
  }

  console.log(`Top ${tools.length} tool(s):`);
  tools.forEach((rawTool, index) => {
    const nestedTool = isRecord(rawTool.tool) ? rawTool.tool : {};
    const tool = { ...nestedTool, ...rawTool };
    const idValue = firstValue(tool, ["id", "toolId", "tool_id"]);
    const endpointValue = firstValue(tool, ["endpoint", "url", "path"]);
    const name = display(
      firstValue(tool, ["name", "toolName", "tool_name", "providerName", "provider"]) ??
        idValue ??
        endpointValue,
    );

    console.log(`\n${index + 1}. ${name}`);
    console.log(`   id: ${display(idValue ?? endpointValue)}`);
    console.log(`   endpoint: ${display(endpointValue ?? idValue)}`);
    console.log(`   description: ${display(firstValue(tool, ["description", "summary"]))}`);
    console.log(`   price: ${formatPrice(firstValue(tool, ["price", "pricing", "cost"]))}`);
  });
}

async function runQuery(query: string, apiKey: string): Promise<boolean> {
  console.log(`\n=== Query: ${query} ===`);

  let response: Response;
  try {
    response = await fetch(DISCOVER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ q: query }),
    });
  } catch (error) {
    console.error(`Network error: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }

  console.log(`HTTP status: ${response.status} ${response.statusText}`.trim());
  const responseText = await response.text();

  if (!response.ok) {
    console.error(`Request failed: ${responseText.slice(0, 2000) || "(empty response body)"}`);
    return false;
  }

  let payload: unknown;
  try {
    payload = responseText ? JSON.parse(responseText) : null;
  } catch {
    console.error("Response was not valid JSON:");
    console.log(responseText.slice(0, 2000));
    return false;
  }

  printTools(payload);
  return true;
}

async function main(): Promise<void> {
  const apiKey = process.env.MONID_API_KEY?.trim();
  if (!apiKey) {
    console.error("MONID_API_KEY is not set. Add it to .env.local; see .env.example.");
    process.exitCode = 1;
    return;
  }

  let allPassed = true;
  for (const query of QUERIES) {
    const passed = await runQuery(query, apiKey);
    allPassed = passed && allPassed;
  }

  if (!allPassed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(`Unexpected error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
