import {
  createLibrary,
  defineComponent,
  generateSystemPrompt,
} from "@openuidev/lang-core";
import { z } from "zod";

import type { ScanMode, ScanResult } from "./types";

export const DOVETAIL_COMPONENT_DESCRIPTIONS = {
  RoomWorkspace:
    "Root vertical editorial shopping board. Its children slot accepts the room header, mode controls, furniture cards, an optional dupe panel, and the budget footer.",
  RoomHeader:
    "Editorial room summary with styleName, vibeSummary, estimatedTotalUsd in USD, and a palette of named hex color swatches.",
  ModeControlBar:
    "Tier and filter pills for the room board. activeTier is budget, balanced, or designer; activeFilter is all, ikea_only, or rent_friendly.",
  FurnitureCard:
    "One verified shoppable furniture result linked to a room photo pin. Prices are USD; buyUrl and monidTool must be copied exactly from verified scan data.",
  DupeComparisonPanel:
    "Comparison of an original item and verified alternatives for one pin. Every alternative includes complete Monid product metadata for the Use This Dupe action; all prices are USD and every buyUrl must come from verified Monid data.",
  BudgetSummaryFooter:
    "Footer with a sourcing tip, trustedStoreCount, and monidCallsCount. Interactive selected totals are computed locally by the studio.",
} as const;

export const colorSwatchSchema = z.object({
  name: z.string().min(1),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const roomWorkspacePropsSchema = z.object({
  children: z.array(z.any()),
});

export const roomHeaderPropsSchema = z.object({
  styleName: z.string().min(1),
  vibeSummary: z.string().min(1),
  estimatedTotalUsd: z.number().finite().nonnegative(),
  palette: z.array(colorSwatchSchema).min(1),
});

export const modeControlBarPropsSchema = z.object({
  activeTier: z.enum(["budget", "balanced", "designer"]),
  activeFilter: z.enum(["all", "ikea_only", "rent_friendly"]),
  totalItems: z.number().int().nonnegative(),
});

export const furnitureCardPropsSchema = z.object({
  pinNumber: z.number().int().positive(),
  itemName: z.string().min(1),
  category: z.string().min(1),
  storeName: z.string().min(1),
  priceUsd: z.number().finite().nonnegative(),
  buyUrl: z.string(),
  matchType: z.enum(["exact", "similar", "ikea_dupe"]),
  matchNote: z.string().min(1),
  isIkea: z.boolean(),
  isTrustedStore: z.boolean(),
  monidTool: z.string().min(1),
  imageUrl: z.string().min(1).optional(),
});

export const dupeAlternativeSchema = z.object({
  title: z.string().min(1),
  storeName: z.string().min(1),
  priceUsd: z.number().finite().nonnegative(),
  originalCurrency: z.string().min(1),
  buyUrl: z.string().min(1),
  imageUrl: z.string().min(1).optional(),
  isIkea: z.boolean(),
  isTrustedStore: z.boolean(),
  matchType: z.enum(["exact", "similar", "ikea_dupe"]),
  monidTool: z.string().min(1),
  whyBetter: z.string().min(1),
});

export const dupeComparisonPanelPropsSchema = z.object({
  pinNumber: z.number().int().positive(),
  originalItem: z.string().min(1),
  originalPriceUsd: z.number().finite().nonnegative(),
  savingsUsd: z.number().finite().nonnegative(),
  alternatives: z.array(dupeAlternativeSchema),
});

export const budgetSummaryFooterPropsSchema = z.object({
  tipText: z.string().min(1),
  trustedStoreCount: z.number().int().nonnegative(),
  monidCallsCount: z.number().int().nonnegative(),
});

const stubRenderer = () => null;

const roomWorkspaceComponent = defineComponent({
  name: "RoomWorkspace",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.RoomWorkspace,
  props: roomWorkspacePropsSchema,
  component: stubRenderer,
});

const roomHeaderComponent = defineComponent({
  name: "RoomHeader",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.RoomHeader,
  props: roomHeaderPropsSchema,
  component: stubRenderer,
});

const modeControlBarComponent = defineComponent({
  name: "ModeControlBar",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.ModeControlBar,
  props: modeControlBarPropsSchema,
  component: stubRenderer,
});

const furnitureCardComponent = defineComponent({
  name: "FurnitureCard",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.FurnitureCard,
  props: furnitureCardPropsSchema,
  component: stubRenderer,
});

const dupeComparisonPanelComponent = defineComponent({
  name: "DupeComparisonPanel",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.DupeComparisonPanel,
  props: dupeComparisonPanelPropsSchema,
  component: stubRenderer,
});

const budgetSummaryFooterComponent = defineComponent({
  name: "BudgetSummaryFooter",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.BudgetSummaryFooter,
  props: budgetSummaryFooterPropsSchema,
  component: stubRenderer,
});

export const dovetailPromptLibrary = createLibrary({
  id: "dovetail-editorial-studio",
  root: "RoomWorkspace",
  components: [
    roomWorkspaceComponent,
    roomHeaderComponent,
    modeControlBarComponent,
    furnitureCardComponent,
    dupeComparisonPanelComponent,
    budgetSummaryFooterComponent,
  ],
  componentGroups: [
    {
      name: "Dovetail room board",
      components: [
        "RoomWorkspace",
        "RoomHeader",
        "ModeControlBar",
        "FurnitureCard",
        "DupeComparisonPanel",
        "BudgetSummaryFooter",
      ],
      notes: ["Use one FurnitureCard per verified scanned item."],
    },
  ],
});

export interface DovetailBoardData {
  roomHeader: z.infer<typeof roomHeaderPropsSchema>;
  modeControlBar: z.infer<typeof modeControlBarPropsSchema>;
  cards: z.infer<typeof furnitureCardPropsSchema>[];
  budgetSummaryFooter: z.infer<typeof budgetSummaryFooterPropsSchema>;
}

export function buildDovetailBoardData(
  scanResult: ScanResult,
  mode: ScanMode,
  filter: string,
): DovetailBoardData {
  const activeFilter = ["all", "ikea_only", "rent_friendly"].includes(filter)
    ? filter as "all" | "ikea_only" | "rent_friendly"
    : "all";
  const estimatedTotalUsd = scanResult.items.reduce((total, item) => {
    const product = item.primaryProduct ?? item.allOptions[0] ?? null;
    return total + (product?.priceUsd ?? 0);
  }, 0);
  const rentFriendlyNote =
    "Rent-friendly styling: freestanding and plug-in pieces are preferred; confirm mounting requirements and lease rules before buying.";

  return {
    roomHeader: {
      styleName: scanResult.roomStyle,
      vibeSummary: scanResult.vibeSummary,
      estimatedTotalUsd: Math.round(estimatedTotalUsd * 100) / 100,
      palette: scanResult.colorPalette.map((color) => ({ ...color })),
    },
    modeControlBar: {
      activeTier: mode,
      activeFilter,
      totalItems: scanResult.items.length,
    },
    cards: scanResult.items.map((item) => {
      const product = item.primaryProduct ?? item.allOptions[0] ?? null;
      return {
        pinNumber: item.pinNumber,
        itemName: product?.title ?? item.name,
        category: item.category,
        storeName: product?.storeName ?? "Unavailable",
        priceUsd: product?.priceUsd ?? 0,
        buyUrl: product?.buyUrl ?? "",
        matchType: product?.matchType ?? "similar",
        matchNote: product
          ? `${item.name} · verified ${product.matchType.replaceAll("_", " ")} match${activeFilter === "rent_friendly" ? `. ${rentFriendlyNote}` : ""}`
          : "No verified live product returned for this pin",
        isIkea: product?.isIkea ?? false,
        isTrustedStore: product?.isTrustedStore ?? false,
        monidTool: product?.monidTool ?? "unavailable",
        ...(product?.imageUrl ? { imageUrl: product.imageUrl } : {}),
      };
    }),
    budgetSummaryFooter: {
      tipText: activeFilter === "rent_friendly"
        ? rentFriendlyNote
        : "Live totals update with In My List. Every buy link comes directly from verified Monid results.",
      trustedStoreCount: scanResult.monidTelemetry.trustedStoreCount,
      monidCallsCount: scanResult.monidTelemetry.totalCalls,
    },
  };
}

const EXAMPLE_PROGRAM = `root = RoomWorkspace([header, controls, card, footer])
header = RoomHeader("Mid-century modern", "Warm oak, linen, and quiet geometric lines.", 129.99, [{ name: "Terracotta", hex: "#B45309" }, { name: "Forest sage", hex: "#2F5233" }])
controls = ModeControlBar("balanced", "all", 1)
card = FurnitureCard(1, "FRÖSET Chair white stained oak veneer", "Chair", "IKEA", 129.99, "https://www.ikea.com/us/en/p/froeset-chair-white-stained-oak-veneer-80425641/", "ikea_dupe", "Verified IKEA alternative with a real product link", true, true, "litescrape:/ikea/search", "https://www.ikea.com/us/en/images/products/froeset-chair-white-stained-oak-veneer__0824154_pe776005_s5.jpg")
footer = BudgetSummaryFooter("Every product link comes from live Monid sourcing.", 1, 2)`;

export function getDovetailSystemPrompt(): string {
  return generateSystemPrompt({
    cloud: true,
    library: dovetailPromptLibrary.toSpec(),
    promptOptions: {
      preamble:
        "You compose Dovetail's warm architectural editorial room board using only the supplied component library.",
      additionalRules: [
        "Emit only valid OpenUI Lang. Never emit Markdown fences, explanations, or prose outside statements.",
        "Write the root statement first and use RoomWorkspace as the only root component.",
        "RoomWorkspace children may contain RoomHeader, ModeControlBar, FurnitureCard, DupeComparisonPanel, and BudgetSummaryFooter.",
        "Render one FurnitureCard for every supplied scanned item, preserving its pinNumber and all verified commerce fields exactly.",
        "Never invent, shorten, normalize, or replace buyUrl, imageUrl, storeName, priceUsd, or monidTool values.",
        "Optional props follow required props in the generated signatures. Omit an unavailable optional imageUrl rather than inventing one.",
        "Do not emit DupeComparisonPanel unless the host explicitly supplies dupe comparison data.",
      ],
      examples: [EXAMPLE_PROGRAM],
    },
  });
}
