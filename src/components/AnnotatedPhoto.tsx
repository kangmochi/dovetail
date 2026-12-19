"use client";

/* eslint-disable @next/next/no-img-element */

import { Crosshair, LoaderCircle } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";

import type { ScanPointRequest } from "@/lib/point-scan";
import type { ScanMode, ScannedRoomItem } from "@/lib/types";
import QuickShopCard from "./QuickShopCard";
import { useRoomStudio } from "./RoomStudioContext";

interface AnnotatedPhotoProps {
  imageDataUrl: string;
  items: ScannedRoomItem[];
  mode: ScanMode;
  onFindDupe: (pinNumber: number, itemName: string, currentPriceUsd: number) => void;
  onScanPoint: (request: ScanPointRequest) => Promise<ScannedRoomItem>;
}

function clampCoordinate(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export default function AnnotatedPhoto({
  imageDataUrl,
  items,
  mode,
  onFindDupe,
  onScanPoint,
}: AnnotatedPhotoProps) {
  const { activePinNumber, setActivePinNumber, selectedPins } = useRoomStudio();
  const [quickShopPinNumber, setQuickShopPinNumber] = useState<number | null>(null);
  const [isPickingCustomItem, setIsPickingCustomItem] = useState(false);
  const [isScanningPoint, setIsScanningPoint] = useState(false);
  const [pointError, setPointError] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const pulseTimeoutsRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const quickShopItem = items.find((item) => item.pinNumber === quickShopPinNumber) ?? null;

  useEffect(() => {
    const timeouts = pulseTimeoutsRef.current;
    return () => {
      for (const timeout of timeouts.values()) clearTimeout(timeout);
      timeouts.clear();
    };
  }, []);

  const scrollToCard = (pinNumber: number) => {
    const card = document.getElementById(`furniture-pin-${pinNumber}`);
    if (!card) return;

    card.scrollIntoView({ behavior: "smooth", block: "center" });
    const previousTimeout = pulseTimeoutsRef.current.get(pinNumber);
    if (previousTimeout) clearTimeout(previousTimeout);
    card.classList.remove("dovetail-card-pulse");
    void card.offsetWidth;
    card.classList.add("dovetail-card-pulse");
    pulseTimeoutsRef.current.set(pinNumber, setTimeout(() => {
      card.classList.remove("dovetail-card-pulse");
      pulseTimeoutsRef.current.delete(pinNumber);
    }, 1800));
  };

  const selectPin = (pinNumber: number) => {
    setActivePinNumber(pinNumber);
    setQuickShopPinNumber(pinNumber);
    scrollToCard(pinNumber);
  };

  const createMarkedImage = (x: number, y: number): string => {
    const image = imageRef.current;
    if (!image?.naturalWidth || !image.naturalHeight) {
      throw new Error("The room photo is not ready for point scanning");
    }

    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Point marking is not supported by this browser");

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const targetX = (x / 100) * canvas.width;
    const targetY = (y / 100) * canvas.height;
    const radius = Math.max(18, Math.min(canvas.width, canvas.height) * 0.035);
    const crosshairLength = radius * 1.8;

    context.beginPath();
    context.arc(targetX, targetY, radius, 0, Math.PI * 2);
    context.strokeStyle="rgba(0, 0, 0, 0.88)";
    context.lineWidth = Math.max(7, radius * 0.24);
    context.stroke();
    context.beginPath();
    context.arc(targetX, targetY, radius, 0, Math.PI * 2);
    context.strokeStyle = "#FFFFFF";
    context.lineWidth = Math.max(3, radius * 0.12);
    context.stroke();
    context.beginPath();
    context.arc(targetX, targetY, radius * 0.68, 0, Math.PI * 2);
    context.strokeStyle = "#B45309";
    context.lineWidth = Math.max(3, radius * 0.10);
    context.stroke();

    const drawCrosshair = (color: string, width: number) => {
      context.beginPath();
      context.moveTo(targetX - crosshairLength, targetY);
      context.lineTo(targetX + crosshairLength, targetY);
      context.moveTo(targetX, targetY - crosshairLength);
      context.lineTo(targetX, targetY + crosshairLength);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.stroke();
    };
    drawCrosshair("rgba(0, 0, 0, 0.88)", Math.max(7, radius * 0.20));
    drawCrosshair("#FFFFFF", Math.max(3, radius * 0.09));

    context.beginPath();
    context.arc(targetX, targetY, Math.max(4, radius * 0.14), 0, Math.PI * 2);
    context.fillStyle = "#B45309";
    context.fill();
    context.strokeStyle = "#FFFFFF";
    context.lineWidth = 2;
    context.stroke();

    return canvas.toDataURL("image/jpeg", 0.9);
  };

  const scanAtPoint = async (x: number, y: number) => {
    setIsScanningPoint(true);
    setPointError(null);
    setQuickShopPinNumber(null);

    try {
      const markedImageDataUrl = createMarkedImage(x, y);
      const item = await onScanPoint({
        imageDataUrl,
        markedImageDataUrl,
        x,
        y,
        existingPinNumbers: items.map((item) => item.pinNumber),
        existingItemNames: items.map((item) => item.name),
        mode,
      });
      setQuickShopPinNumber(item.pinNumber);
      setActivePinNumber(item.pinNumber);
      setIsPickingCustomItem(false);
    } catch (error) {
      setPointError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsScanningPoint(false);
    }
  };

  const handlePhotoClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!isPickingCustomItem) return;
    event.preventDefault();
    event.stopPropagation();
    if (isScanningPoint) return;

    const image = imageRef.current;
    if (!image) return;
    const bounds = image.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = clampCoordinate(((event.clientX - bounds.left) / bounds.width) * 100);
    const y = clampCoordinate(((event.clientY - bounds.top) / bounds.height) * 100);
    void scanAtPoint(x, y);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E2D8] bg-white px-4 py-3">
        <button
          type="button"
          disabled={isScanningPoint}
          aria-pressed={isPickingCustomItem}
          onClick={() => {
            setPointError(null);
            setIsPickingCustomItem((current) => !current);
          }}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${
            isPickingCustomItem
              ? "bg-[#B45309] text-white hover:bg-[#92400E]"
              : "bg-[#F3EFE8] text-[#4E463E] hover:bg-[#E9E0D3]"
          }`}
        >
          {isScanningPoint ? (
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Crosshair className="h-4 w-4" aria-hidden="true" />
          )}
          {isScanningPoint
            ? "Scanning selected point…"
            : isPickingCustomItem
              ? "Cancel point scan"
              : "Tap photo to scan any item"}
        </button>
        <span className="text-[10px] uppercase tracking-[0.14em] text-[#8A8075]">
          {items.length} pins
        </span>
      </div>

      <figure className="overflow-hidden rounded-[22px] border border-[#E7E2D8] bg-white shadow-[0_18px_50px_rgba(28,25,23,0.08)]">
        <div className="flex justify-center bg-[#EEE8DE]">
          <div
            data-point-picking={isPickingCustomItem}
            onClickCapture={handlePhotoClickCapture}
            className={`relative inline-block max-w-full ${isPickingCustomItem ? "cursor-crosshair" : ""}`}
          >
            <img
              ref={imageRef}
              src={imageDataUrl}
              alt="Uploaded room with numbered furniture pins"
              draggable={false}
              className={`block w-auto max-w-full select-none transition-[max-height] ${isPickingCustomItem ? "cursor-crosshair" : ""} ${quickShopItem ? "max-h-[52vh]" : "max-h-[68vh]"}`}
            />

            {isPickingCustomItem && (
              <div className="pointer-events-none absolute inset-x-3 top-3 z-30 rounded-full bg-[#1C1917]/90 px-4 py-2 text-center text-xs font-medium text-white shadow-lg">
                {isScanningPoint
                  ? "Identifying the exact item and sourcing live prices…"
                  : "Click any furniture or decor piece in the photo to scan it"}
              </div>
            )}

            {items.map((item) => {
              const isActive = activePinNumber === item.pinNumber;
              const isSelected = selectedPins.has(item.pinNumber);

              return (
                <button
                  key={item.pinNumber}
                  type="button"
                  tabIndex={isPickingCustomItem ? -1 : 0}
                  aria-label={`Pin ${item.pinNumber}: ${item.name}`}
                  aria-pressed={isActive}
                  onMouseEnter={() => { if (!isPickingCustomItem) setActivePinNumber(item.pinNumber); }}
                  onFocus={() => setActivePinNumber(item.pinNumber)}
                  onClick={() => selectPin(item.pinNumber)}
                  className={`absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-xs font-bold shadow-[0_4px_14px_rgba(28,25,23,0.28)] outline-none transition-all focus-visible:ring-4 focus-visible:ring-white/80 ${
                    isActive
                      ? "z-20 scale-125 border-white bg-[#B45309] text-white"
                      : isSelected
                        ? "z-10 border-white bg-[#2F5233] text-white hover:scale-110"
                        : "z-10 border-white bg-[#1C1917] text-white hover:scale-110"
                  }`}
                  style={{ left: `${item.x}%`, top: `${item.y}%` }}
                >
                  {item.pinNumber}
                </button>
              );
            })}
          </div>
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7E2D8] px-5 py-3 text-xs text-[#756C61]">
          <span>{items.length} detected pieces</span>
          <span className="hidden sm:inline">Click a pin for quick shop · Hover to highlight</span>
        </figcaption>
      </figure>

      {pointError && (
        <p role="alert" className="rounded-2xl border border-[#E4B8A4] bg-[#FFF5F0] px-4 py-3 text-sm text-[#8C3B23]">
          {pointError}
        </p>
      )}

      {quickShopItem && (
        <QuickShopCard
          item={quickShopItem}
          onClose={() => {
            setQuickShopPinNumber(null);
            setActivePinNumber(null);
          }}
          onFindDupe={onFindDupe}
        />
      )}
    </div>
  );
}
