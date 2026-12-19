# Dovetail

**Drop a room photo, pull every piece straight to IKEA & trusted stores**

[Live Demo](https://dovetail-amber-chi.vercel.app) · [Demo Video (YouTube)](https://youtu.be/PbA8HieeeZI) · [GitHub Repo](https://github.com/kangmochi/dovetail)

Dovetail is an anti-chat interior sourcing studio built for the **Burn The Chat (OpenUI Buildathon)** under the **Application** track and **Best Use of Monid**. Upload, drop, or paste any room photo and Dovetail extracts each piece of furniture, maps numbered pins directly onto the photo, sources real store listings through **Monid**, and streams a live interactive shopping workbench using **OpenUI Lang** with zero chat bubbles.

## Why Dovetail

- **Zero Chat Interface:** Every scan streams directly into a two-pane architectural editorial workspace. Hover or click any numbered pin on the room photo to open a Quick-Shop card or highlight its matching product card.
- **Point-to-Scan Any Missed Item:** Click **"Tap photo to scan any item"** and tap anywhere on the photo. Dovetail marks the exact coordinates, runs multimodal vision on that point, queries Monid live, and drops a new shoppable pin onto the room.
- **Direct Official Store Sourcing via Monid:** Instead of hallucinated URLs or generic search links, Dovetail orchestrates **5 live Monid endpoints** to pull verified products, live prices, thumbnails, and direct official retailer URLs across 15 trusted stores (IKEA, Wayfair, Amazon, Target, West Elm, CB2, Crate & Barrel, Article, Pottery Barn, MUJI, Anthropologie, Design Within Reach, HAY, Herman Miller, and Restoration Hardware).
- **Interactive Actions Powered by OpenUI `onAction`:**
  - **Shop by Tier:** Switch cleanly between `Budget`, `Balanced`, and `Designer` without cross-filter contamination (cached per filter snapshot).
  - **Shop Filters:** Filter by `All stores`, `IKEA only` (live IKEA sourcing per pin), or `Rent-friendly` (freestanding & plug-in focus).
  - **Find Cheaper Dupe & One-Click Swap:** Click **Find Cheaper Dupe** on any card to stream a live `DupeComparisonPanel` with verified cheaper alternatives and real dollar savings, then click **Use This Dupe** to swap it straight into your board.
- **Instant 9-Currency Conversion & Export:** Switch live between `USD`, `EUR`, `GBP`, `IDR`, `CNY`, `KRW`, `JPY`, `AUD`, and `SGD` with zero extra API calls, toggle items in your list for live budget math, and copy or export your shopping list to CSV.

## Architecture

```text
Room Photo (Upload / Drag & Drop / Ctrl+V / Curated Presets)
  │
  ├─► POST /api/scan
  │     ├─ Multimodal Vision (OpenUI Gateway · google/gemini-4-neon-free)
  │     │    └─ Extracts room style, 5-color palette, pin (x%, y%) coordinates, and detailed visual queries
  │     └─ Parallel Monid Sourcing (https://api.monid.ai/v1/run)
  │          ├─ litescrape:/ikea/search
  │          ├─ litescrape:/target/search
  │          ├─ litescrape:/amazon/search
  │          ├─ everyinfra:/google_shopping/search
  │          └─ litescrape:/google/shopping-merchant-urls
  │
  ├─► POST /api/ui-stream
  │     └─ Streams OpenUI Lang from custom library (`src/lib/dovetail-spec.ts`) into `<Renderer />`
  │
  ├─► POST /api/action (triggered by OpenUI `<Renderer onAction={...} />`)
  │     ├─ FIND_DUPE   -> Monid dupe hunt -> streams `DupeComparisonPanel`
  │     └─ CHANGE_MODE -> Re-sources tier/filter -> streams updated `RoomWorkspace`
  │
  └─► POST /api/scan-point
        └─ Targets exact (x%, y%) crosshair marker -> Vision + Monid -> appends custom pin live
```

## Custom OpenUI Library (`@openuidev/react-lang`)

Dovetail splits its server-safe Zod v4 schema and prompt generator (`src/lib/dovetail-spec.ts`) from its client React renderers (`src/lib/dovetail-library.tsx`), defining 6 bespoke OpenUI components:

1. `RoomWorkspace` (root vertical editorial layout)
2. `RoomHeader` (interior style, vibe summary, total estimate, and clickable hex color swatches)
3. `ModeControlBar` (interactive tier and store/housing filter pills wired to `useTriggerAction`)
4. `FurnitureCard` (photo-pin sync, verified store badge, live currency price, direct store link, and dupe trigger)
5. `DupeComparisonPanel` (cheaper verified alternatives, real savings badge, and one-click `Use This Dupe` swap)
6. `BudgetSummaryFooter` (live selected-item total, Monid telemetry summary, Copy List, and Export CSV)

## Monid Integration

Dovetail uses Monid (`https://api.monid.ai`) as its live commerce engine with strict **zero-hallucinated-URL** validation (every outbound `buyUrl` is verified directly from Monid responses):

- `litescrape:/ikea/search` for direct `ikea.com` catalog matches and affordable IKEA dupes
- `litescrape:/target/search` and `litescrape:/amazon/search` for direct retailer product links
- `everyinfra:/google_shopping/search` paired with `litescrape:/google/shopping-merchant-urls` to resolve direct merchant links across Wayfair, West Elm, Crate & Barrel, CB2, Article, and Designer brands
- Live `MonidTelemetryBar` surfaces real-time call counts, active Monid tools, trusted store count, and actual USD cost per room scan

## Local Setup

### Prerequisites
- Node.js 20+
- An OpenUI Cloud Gateway key (`THESYS_API_KEY`)
- A Monid API key (`MONID_API_KEY`) from [app.monid.ai](https://app.monid.ai)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Mint a free OpenUI Cloud Gateway key (writes `THESYS_API_KEY` to `.env`):

```bash
npm run generate:apiKey
```

Copy `.env.example` to `.env.local` and add your Monid API key:

```bash
cp .env.example .env.local
```

```env
MONID_API_KEY=your_monid_api_key
```

### 3. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click one of the 3 curated demo rooms, or drop/paste any interior photo.

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4)
- **Generative UI:** `@openuidev/react-lang`, `@openuidev/lang-core`, Zod v4
- **Live Commerce Data:** Monid REST API (`https://api.monid.ai`)
- **AI & Vision:** Vercel AI SDK (`ai` + `@ai-sdk/openai`) via OpenUI Cloud Gateway
- **Client State:** Zustand (instant 9-currency conversion) & React Context (photo-pin and list sync)
