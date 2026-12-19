"use client";

/* eslint-disable @next/next/no-img-element */

import { Armchair, ArrowUpRight, X } from "lucide-react";

import { getBuyLinkPresentation } from "@/lib/commerce";
import type { ScannedRoomItem, StoreProduct } from "@/lib/types";
import { useRoomStudio } from "./RoomStudioContext";

interface QuickShopCardProps {
  item: ScannedRoomItem;
  onClose: () => void;
  onFindDupe: (pinNumber: number, itemName: string, currentPriceUsd: number) => void;
}

export function productForRoomItem(item: ScannedRoomItem): StoreProduct | null {
  return item.primaryProduct ?? item.allOptions[0] ?? null;
}

export default function QuickShopCard({ item, onClose, onFindDupe }: QuickShopCardProps) {
  const { formatPrice, currency } = useRoomStudio();
  const product = productForRoomItem(item);
  const buyLink = product ? getBuyLinkPresentation(product.buyUrl, product.storeName) : null;
  const hasSecureImage = product?.imageUrl?.startsWith("https://") ?? false;

  return (
    <article
      data-quick-shop-pin={item.pinNumber}
      aria-label={`Selected Pin Quick-Shop Card for pin ${item.pinNumber}`}
      className="rounded-[22px] border border-[#D8B39D] bg-white p-5 shadow-[0_16px_45px_rgba(180,83,9,0.10)]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#1C1917] px-2.5 py-1 font-mono text-[10px] text-white">
            PIN {String(item.pinNumber).padStart(2, "0")}
          </span>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B45309]">
            Selected Pin Quick-Shop
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close quick-shop card"
          className="rounded-full p-1.5 text-[#756C61] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 flex gap-4">
        <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#F1EBE2] text-[#B45309]">
          {product && hasSecureImage ? (
            <img src={product.imageUrl} alt={product.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          ) : (
            <Armchair className="h-9 w-9" strokeWidth={1.25} aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-serif text-xl leading-tight text-[#1C1917]">
            {product?.title ?? item.name}
          </h3>
          <p className="mt-1 text-xs font-medium text-[#756C61]">
            {product?.storeName ?? "No verified store"}
          </p>
          <p className="mt-2 font-serif text-2xl text-[#1C1917]">
            {product ? formatPrice(product.priceUsd) : "Price unavailable"}
          </p>
          <p className="mt-0.5 text-[10px] uppercase tracking-[0.12em] text-[#8A8075]">
            {product ? `Live price · ${currency}` : "No verified live result"}
          </p>
        </div>
      </div>

      {product && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#EEE9E0] pt-4">
          {buyLink?.hostname && (
            <a
              href={product.buyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-[#2F5233] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#243F27]"
            >
              {buyLink.label}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {product.priceUsd > 0 && (
            <button
              type="button"
              onClick={() => onFindDupe(item.pinNumber, product.title, product.priceUsd)}
              className="inline-flex items-center gap-2 rounded-full border border-[#B45309] px-4 py-2.5 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#B45309] hover:text-white"
            >
              Find Cheaper Dupe
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </article>
  );
}
