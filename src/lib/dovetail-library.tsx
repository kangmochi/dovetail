"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import {
  Armchair,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
} from "lucide-react";
import {
  createLibrary,
  defineComponent,
  useIsStreaming,
  useRenderNode,
  useTriggerAction,
  type ComponentRenderProps,
} from "@openuidev/react-lang";
import type { z } from "zod";

import { copyTextToClipboard, useRoomStudio } from "@/components/RoomStudioContext";
import { getBuyLinkPresentation } from "@/lib/commerce";
import { CURRENCY_RATES_FROM_USD } from "@/lib/stores";
import {
  DOVETAIL_COMPONENT_DESCRIPTIONS,
  budgetSummaryFooterPropsSchema,
  dupeComparisonPanelPropsSchema,
  furnitureCardPropsSchema,
  modeControlBarPropsSchema,
  roomHeaderPropsSchema,
  roomWorkspacePropsSchema,
} from "./dovetail-spec";

type ViewProps<T extends z.ZodType> = ComponentRenderProps<z.infer<T>>;

function RoomWorkspaceView({ props }: ViewProps<typeof roomWorkspacePropsSchema>) {
  const renderNode = useRenderNode();

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 pb-12">
      {renderNode(props.children)}
    </div>
  );
}

function RoomHeaderView({ props }: ViewProps<typeof roomHeaderPropsSchema>) {
  const { formatPrice } = useRoomStudio();
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const copySwatch = async (hex: string) => {
    try {
      await copyTextToClipboard(hex);
      setCopiedHex(hex);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setCopiedHex(null), 1800);
    } catch {
      setCopiedHex(null);
    }
  };

  return (
    <header className="rounded-[24px] border border-[#E7E2D8] bg-white p-6 shadow-[0_14px_40px_rgba(28,25,23,0.05)] sm:p-8">
      <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
        <div className="max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[#B45309]">
            Room direction
          </p>
          <h2 className="mt-2 font-serif text-3xl tracking-[-0.02em] text-[#1C1917] sm:text-4xl">
            {props.styleName}
          </h2>
          <p className="mt-3 text-sm leading-6 text-[#6F675D]">{props.vibeSummary}</p>
        </div>
        <div className="shrink-0 sm:text-right">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8A8075]">
            Estimated board total
          </p>
          <p className="mt-1 font-serif text-3xl text-[#1C1917]">
            {formatPrice(props.estimatedTotalUsd)}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-3 border-t border-[#EEE9E0] pt-5">
        {props.palette.map((color) => (
          <button
            key={`${color.name}-${color.hex}`}
            type="button"
            onClick={() => void copySwatch(color.hex)}
            className="group flex items-center gap-2 rounded-full border border-[#E7E2D8] bg-[#FAF8F5] py-1.5 pl-1.5 pr-3 text-left outline-none transition-colors hover:border-[#B45309] focus-visible:ring-2 focus-visible:ring-[#B45309]"
            title={`Copy ${color.name} ${color.hex}`}
          >
            <span
              className="h-7 w-7 rounded-full border border-black/10 shadow-inner"
              style={{ backgroundColor: color.hex }}
              aria-hidden="true"
            />
            <span>
              <span className="block text-[11px] font-medium text-[#4E463E]">{color.name}</span>
              <span className="block font-mono text-[9px] uppercase text-[#8A8075]">
                {copiedHex === color.hex ? "Copied" : color.hex}
              </span>
            </span>
            {copiedHex === color.hex && (
              <Check className="h-3.5 w-3.5 text-[#2F5233]" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </header>
  );
}

const TIER_OPTIONS = [
  { id: "budget", label: "Budget" },
  { id: "balanced", label: "Balanced" },
  { id: "designer", label: "Designer" },
] as const;

const FILTER_OPTIONS = [
  { id: "all", label: "All stores" },
  { id: "ikea_only", label: "IKEA only" },
  { id: "rent_friendly", label: "Rent-friendly" },
] as const;

function ModeControlBarView({ props }: ViewProps<typeof modeControlBarPropsSchema>) {
  const triggerAction = useTriggerAction();
  const isStreaming = useIsStreaming();

  const changeMode = (
    tier: typeof TIER_OPTIONS[number]["id"],
    filter: typeof FILTER_OPTIONS[number]["id"],
  ) => {
    void triggerAction("Switch mode", undefined, {
      type: "CHANGE_MODE",
      params: { tier, filter },
    });
  };

  return (
    <section className="flex flex-col gap-4 rounded-[20px] border border-[#E7E2D8] bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8A8075]">
          Shop by tier
        </span>
        {TIER_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={isStreaming}
            onClick={() => changeMode(option.id, props.activeFilter)}
            className={`rounded-full px-3.5 py-2 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-50 ${
              props.activeTier === option.id
                ? "bg-[#B45309] text-white"
                : "bg-[#F3EFE8] text-[#655C52] hover:bg-[#E9E0D3]"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTER_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={isStreaming}
            onClick={() => changeMode(props.activeTier, option.id)}
            className={`rounded-full border px-3 py-1.5 text-[11px] transition-colors disabled:cursor-wait disabled:opacity-50 ${
              props.activeFilter === option.id
                ? "border-[#2F5233] bg-[#2F5233] text-white"
                : "border-[#DED7CB] text-[#655C52] hover:border-[#2F5233]"
            }`}
          >
            {option.label}
          </button>
        ))}
        <span className="ml-1 text-[11px] text-[#8A8075]">{props.totalItems} pieces</span>
      </div>
    </section>
  );
}

function FurnitureCardView({ props }: ViewProps<typeof furnitureCardPropsSchema>) {
  const {
    activePinNumber,
    setActivePinNumber,
    selectedPins,
    togglePin,
    itemPricesByPin,
    registerItem,
    formatPrice,
    currency,
  } = useRoomStudio();
  const triggerAction = useTriggerAction();
  const isStreaming = useIsStreaming();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const isActive = activePinNumber === props.pinNumber;
  const isSelected = selectedPins.has(props.pinNumber);
  const isUnavailable = props.monidTool === "unavailable";
  const buyLink = getBuyLinkPresentation(props.buyUrl, props.storeName);
  const hasSecureBuyUrl = buyLink.hostname !== null;
  const storedItem = itemPricesByPin.get(props.pinNumber);
  const resolvedImageUrl =
    (typeof props.imageUrl === "string" && props.imageUrl.startsWith("https://")
      ? props.imageUrl
      : undefined) ??
    (typeof storedItem?.imageUrl === "string" && storedItem.imageUrl.startsWith("https://")
      ? storedItem.imageUrl
      : undefined);
  const hasSecureImageUrl = Boolean(resolvedImageUrl) && failedImageUrl !== resolvedImageUrl;

  useEffect(() => {
    if (isUnavailable) return;
    registerItem({
      pinNumber: props.pinNumber,
      name: props.itemName,
      storeName: props.storeName,
      priceUsd: props.priceUsd,
      buyUrl: props.buyUrl,
      ...(resolvedImageUrl ? { imageUrl: resolvedImageUrl } : {}),
    });
  }, [
    props.pinNumber,
    props.itemName,
    props.storeName,
    props.priceUsd,
    props.buyUrl,
    resolvedImageUrl,
    isUnavailable,
    registerItem,
  ]);

  return (
    <article
      id={`furniture-pin-${props.pinNumber}`}
      data-furniture-pin={props.pinNumber}
      tabIndex={0}
      onMouseEnter={() => setActivePinNumber(props.pinNumber)}
      onFocus={() => setActivePinNumber(props.pinNumber)}
      onClick={() => setActivePinNumber(props.pinNumber)}
      className={`scroll-mt-28 rounded-[22px] border bg-white p-5 outline-none transition-all focus-visible:ring-2 focus-visible:ring-[#B45309] ${
        isActive
          ? "border-[#B45309] shadow-[0_16px_45px_rgba(180,83,9,0.13)] ring-1 ring-[#B45309]"
          : isSelected
            ? "border-[#B9C8B7] shadow-[0_10px_30px_rgba(28,25,23,0.05)]"
            : "border-[#E7E2D8] shadow-[0_10px_30px_rgba(28,25,23,0.04)]"
      }`}
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <div className="flex h-44 w-full shrink-0 items-center justify-center overflow-hidden rounded-[16px] bg-[#F1EBE2] text-[#B45309] sm:h-40 sm:w-40">
          {hasSecureImageUrl && resolvedImageUrl ? (
            <img
              src={resolvedImageUrl}
              alt={props.itemName}
              referrerPolicy="no-referrer"
              onError={() => setFailedImageUrl(resolvedImageUrl)}
              className="h-full w-full object-cover"
            />
          ) : (
            <Armchair className="h-12 w-12" strokeWidth={1.25} aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#1C1917] px-2.5 py-1 font-mono text-[10px] text-white">
              PIN {String(props.pinNumber).padStart(2, "0")}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8A8075]">
              {props.category}
            </span>
            <span className="rounded-full bg-[#F3EFE8] px-2.5 py-1 text-[10px] text-[#6A6157]">
              {isUnavailable ? "unavailable" : props.matchType.replaceAll("_", " ")}
            </span>
            {props.isIkea && (
              <span className="rounded-full bg-[#E8F0E6] px-2.5 py-1 text-[10px] font-medium text-[#2F5233]">
                IKEA
              </span>
            )}
            {props.isTrustedStore && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0E6] px-2.5 py-1 text-[10px] font-medium text-[#2F5233]">
                <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Trusted store
              </span>
            )}
          </div>

          <h3 className="mt-3 font-serif text-2xl leading-tight text-[#1C1917]">
            {props.itemName}
          </h3>
          <p className="mt-1 text-sm font-medium text-[#5F564C]">{props.storeName}</p>
          <p className="mt-2 text-sm leading-6 text-[#756C61]">{props.matchNote}</p>
          <p className="mt-2 truncate font-mono text-[10px] text-[#9A9085]" title={props.monidTool}>
            {props.monidTool}
          </p>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-serif text-3xl text-[#1C1917]">
                {isUnavailable ? "Price unavailable" : formatPrice(props.priceUsd)}
              </p>
              <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[#8A8075]">
                {isUnavailable ? "No verified live result" : `Live price · ${currency}`}
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#F3EFE8] px-3 py-2 text-xs font-medium text-[#4E463E]">
              <input
                type="checkbox"
                checked={isSelected}
                disabled={isUnavailable}
                onChange={() => togglePin(props.pinNumber)}
                className="h-4 w-4 accent-[#2F5233]"
              />
              In My List
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[#EEE9E0] pt-4">
            {hasSecureBuyUrl && (
              <a
                href={props.buyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#2F5233] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#243F27]"
              >
                {buyLink.label}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              disabled={isStreaming || isUnavailable}
              onClick={() => void triggerAction("Find cheaper dupe", undefined, {
                type: "FIND_DUPE",
                params: {
                  pinNumber: props.pinNumber,
                  itemName: props.itemName,
                  currentPriceUsd: props.priceUsd,
                },
              })}
              className="inline-flex items-center gap-2 rounded-full border border-[#B45309] px-4 py-2.5 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#B45309] hover:text-white disabled:cursor-wait disabled:opacity-50"
            >
              Find Cheaper Dupe
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function DupeComparisonPanelView({ props }: ViewProps<typeof dupeComparisonPanelPropsSchema>) {
  const { formatPrice } = useRoomStudio();
  const triggerAction = useTriggerAction();
  const isStreaming = useIsStreaming();

  return (
    <section className="rounded-[24px] border border-[#D8B39D] bg-white p-5 shadow-[0_16px_45px_rgba(180,83,9,0.08)] sm:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#B45309]">
            Dupe comparison · Pin {String(props.pinNumber).padStart(2, "0")}
          </p>
          <h2 className="mt-2 font-serif text-3xl leading-tight text-[#1C1917]">{props.originalItem}</h2>
        </div>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => void triggerAction("Back to room", undefined, {
            type: "BACK_TO_ROOM",
            params: {},
          })}
          className="inline-flex items-center gap-2 self-start rounded-full border border-[#DED7CB] px-4 py-2 text-xs font-medium text-[#5F564C] hover:border-[#B45309] hover:text-[#B45309] disabled:opacity-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to Room
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl bg-[#FAF8F5] p-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#8A8075]">Original</p>
          <p className="mt-1 font-serif text-2xl text-[#1C1917]">
            {formatPrice(props.originalPriceUsd)}
          </p>
        </div>
        <p className="pb-1 text-sm font-semibold text-[#2F5233]">
          {props.savingsUsd > 0
            ? `Save ${formatPrice(props.savingsUsd)}`
            : "No price reduction verified"}
        </p>
      </div>

      {!Array.isArray(props.alternatives) || props.alternatives.length === 0 ? (
        <div className="mt-5 rounded-[18px] border border-dashed border-[#DED7CB] bg-[#FAF8F5] p-6 text-sm leading-6 text-[#756C61]">
          {isStreaming
            ? "Loading verified cheaper alternatives…"
            : "No verified alternatives came back for this pin. Return to the room or try another search; Dovetail will not invent a product, price, or link."}
        </div>
      ) : (
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          {props.alternatives.map((alternative, index) => {
            if (!alternative) return null;
            const buyLink = getBuyLinkPresentation(alternative.buyUrl, alternative.storeName);
            const hasSecureBuyUrl = buyLink.hostname !== null;
            const hasSecureImageUrl = typeof alternative.imageUrl === "string" && alternative.imageUrl.startsWith("https://");

            return (
              <article
                key={`${alternative.buyUrl}-${index}`}
                className="min-w-0 rounded-[18px] border border-[#E7E2D8] bg-white p-4"
              >
                <div className="flex gap-4">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#F1EBE2] text-[#B45309]">
                    {hasSecureImageUrl ? (
                      <img
                        src={alternative.imageUrl}
                        alt={alternative.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Armchair className="h-8 w-8" strokeWidth={1.25} aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif text-lg leading-snug text-[#1C1917]">
                      {alternative.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#756C61]">
                      {alternative.storeName}{alternative.isIkea ? " · IKEA" : ""}
                    </p>
                    <p className="mt-2 font-serif text-2xl text-[#1C1917]">
                      {formatPrice(alternative.priceUsd)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-[#756C61]">{alternative.whyBetter}</p>
                {hasSecureBuyUrl && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#EEE9E0] pt-4">
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() => void triggerAction("Use this dupe", undefined, {
                        type: "REPLACE_ITEM",
                        params: {
                          pinNumber: props.pinNumber,
                          title: alternative.title,
                          storeName: alternative.storeName,
                          priceUsd: alternative.priceUsd,
                          originalCurrency: alternative.originalCurrency,
                          buyUrl: alternative.buyUrl,
                          ...(alternative.imageUrl ? { imageUrl: alternative.imageUrl } : {}),
                          isIkea: alternative.isIkea,
                          isTrustedStore: alternative.isTrustedStore,
                          matchType: alternative.matchType,
                          monidTool: alternative.monidTool,
                        },
                      })}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#B45309] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#92400E] disabled:cursor-wait disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Use This Dupe
                    </button>
                    <a
                      href={alternative.buyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-xs font-semibold text-[#2F5233] hover:text-[#B45309]"
                    >
                      {buyLink.label}
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function csvCell(value: string | number): string {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function BudgetSummaryFooterView({ props }: ViewProps<typeof budgetSummaryFooterPropsSchema>) {
  const {
    selectedItems,
    selectedTotalUsd,
    formatPrice,
    convertPrice,
    currency,
  } = useRoomStudio();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const showCopyStatus = (status: "copied" | "error") => {
    setCopyStatus(status);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopyStatus("idle"), 2000);
  };

  const copyShoppingList = async () => {
    const lines = [
      "Dovetail Shopping List",
      "",
      ...selectedItems.map((item) =>
        `${item.pinNumber}. ${item.name} | ${item.storeName} | ${formatPrice(item.priceUsd)} | ${item.buyUrl}`,
      ),
      "",
      `Selected total: ${formatPrice(selectedTotalUsd)}`,
    ];

    try {
      await copyTextToClipboard(lines.join("\n"));
      showCopyStatus("copied");
    } catch {
      showCopyStatus("error");
    }
  };

  const exportCsv = () => {
    const rows: (string | number)[][] = [
      ["Pin", "Item", "Store", "Price USD", `Price ${currency}`, "Buy URL"],
      ...selectedItems.map((item) => [
        item.pinNumber,
        item.name,
        item.storeName,
        item.priceUsd,
        convertPrice(item.priceUsd).toFixed(2),
        item.buyUrl,
      ]),
      ["", "Selected total", "", selectedTotalUsd, convertPrice(selectedTotalUsd).toFixed(2), ""],
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dovetail-shopping-list.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <footer className="rounded-[24px] border border-[#D8D0C2] bg-[#1C1917] p-6 text-white shadow-[0_18px_50px_rgba(28,25,23,0.16)] sm:p-8">
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div className="max-w-xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#D8A47F]">
            Your editorial shopping list
          </p>
          <p className="mt-3 font-serif text-2xl leading-snug">{props.tipText}</p>
          <p className="mt-3 text-xs leading-5 text-[#C8BFB4]">
            {props.trustedStoreCount} trusted stores · {props.monidCallsCount} Monid calls · {selectedItems.length} selected pieces
          </p>
        </div>
        <div className="lg:text-right">
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#C8BFB4]">Live selected total</p>
          <p className="mt-1 font-serif text-4xl text-white">{formatPrice(selectedTotalUsd)}</p>
          <p className="mt-1 text-[10px] text-[#C8BFB4]">Converted to {currency} · {CURRENCY_RATES_FROM_USD[currency]} per USD</p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-white/15 pt-5">
        <button
          type="button"
          disabled={selectedItems.length === 0}
          onClick={() => void copyShoppingList()}
          className="inline-flex items-center gap-2 rounded-full bg-[#FAF8F5] px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {copyStatus === "copied" ? <Check className="h-4 w-4 text-[#2F5233]" /> : <Copy className="h-4 w-4" />}
          {copyStatus === "copied" ? "Copied" : copyStatus === "error" ? "Copy failed" : "Copy Shopping List"}
        </button>
        <button
          type="button"
          disabled={selectedItems.length === 0}
          onClick={exportCsv}
          className="inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
        </button>
      </div>
    </footer>
  );
}

const RoomWorkspaceComponent = defineComponent({
  name: "RoomWorkspace",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.RoomWorkspace,
  props: roomWorkspacePropsSchema,
  component: RoomWorkspaceView,
});

const RoomHeaderComponent = defineComponent({
  name: "RoomHeader",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.RoomHeader,
  props: roomHeaderPropsSchema,
  component: RoomHeaderView,
});

const ModeControlBarComponent = defineComponent({
  name: "ModeControlBar",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.ModeControlBar,
  props: modeControlBarPropsSchema,
  component: ModeControlBarView,
});

const FurnitureCardComponent = defineComponent({
  name: "FurnitureCard",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.FurnitureCard,
  props: furnitureCardPropsSchema,
  component: FurnitureCardView,
});

const DupeComparisonPanelComponent = defineComponent({
  name: "DupeComparisonPanel",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.DupeComparisonPanel,
  props: dupeComparisonPanelPropsSchema,
  component: DupeComparisonPanelView,
});

const BudgetSummaryFooterComponent = defineComponent({
  name: "BudgetSummaryFooter",
  description: DOVETAIL_COMPONENT_DESCRIPTIONS.BudgetSummaryFooter,
  props: budgetSummaryFooterPropsSchema,
  component: BudgetSummaryFooterView,
});

export const dovetailLibrary = createLibrary({
  id: "dovetail-editorial-studio",
  root: "RoomWorkspace",
  components: [
    RoomWorkspaceComponent,
    RoomHeaderComponent,
    ModeControlBarComponent,
    FurnitureCardComponent,
    DupeComparisonPanelComponent,
    BudgetSummaryFooterComponent,
  ],
});
