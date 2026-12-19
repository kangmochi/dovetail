"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { ArrowRight, ImagePlus, LoaderCircle, Upload } from "lucide-react";

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1200;

function isSupportedImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(jpe?g|jfif|png|webp|avif|gif|bmp)$/i.test(file.name);
}

const DEMO_ROOMS = [
  {
    id: "japandi",
    title: "Warm Japandi Living Room",
    src: "/demos/japandi-living.jpg",
    alt: "Warm neutral living room with a linen sofa, oak tables, and natural textures",
    note: "Soft neutrals · warm oak",
  },
  {
    id: "midcentury",
    title: "Mid-Century Reading Nook",
    src: "/demos/midcentury-nook.jpg",
    alt: "Mid-century reading nook with a yellow lounge chair and brass floor lamp",
    note: "Sculpted chair · brass light",
  },
  {
    id: "scandi",
    title: "Minimalist Scandi Bedroom",
    src: "/demos/scandi-bedroom.jpg",
    alt: "Minimalist bedroom with white linen bedding and warm timber walls",
    note: "White linen · pale timber",
  },
] as const;

type DemoRoom = (typeof DEMO_ROOMS)[number];

async function resizeImageUrl(source: string): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("The selected image could not be read"));
    element.src = source;
  });

  const largestDimension = Math.max(image.naturalWidth, image.naturalHeight);
  if (!largestDimension) throw new Error("The selected image has invalid dimensions");

  const scale = Math.min(1, MAX_IMAGE_DIMENSION / largestDimension);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image resizing is not supported by this browser");

  context.fillStyle = "#FAF8F5";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image file"));
    };
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
}

async function resizeFile(file: File): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  return await resizeImageUrl(dataUrl);
}

interface RoomUploaderProps {
  onScan: (imageDataUrl: string) => Promise<void>;
  isScanning: boolean;
  error?: string | null;
}

export default function RoomUploader({ onScan, isScanning, error }: RoomUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [activeDemo, setActiveDemo] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const isBusy = isScanning || isResizing;

  const processFile = useCallback(async (file: File | undefined) => {
    if (!file || isBusy) return;
    setLocalError(null);
    setActiveDemo(null);

    if (!isSupportedImageFile(file)) {
      setLocalError(`Unsupported file "${file.name || file.type}". Choose a JPEG, PNG, WebP, or AVIF photo.`);
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setLocalError("Choose an image smaller than 20 MiB.");
      return;
    }

    setIsResizing(true);
    try {
      const imageDataUrl = await resizeFile(file);
      setPreviewSrc(imageDataUrl);
      await onScan(imageDataUrl);
    } catch (scanError) {
      setPreviewSrc(null);
      setLocalError(scanError instanceof Error ? scanError.message : String(scanError));
    } finally {
      setIsResizing(false);
    }
  }, [isBusy, onScan]);

  const processDemo = useCallback(async (demo: DemoRoom) => {
    if (isBusy) return;
    setLocalError(null);
    setActiveDemo(demo.id);
    setIsResizing(true);

    try {
      const imageDataUrl = await resizeImageUrl(demo.src);
      await onScan(imageDataUrl);
    } catch (scanError) {
      setLocalError(scanError instanceof Error ? scanError.message : String(scanError));
    } finally {
      setIsResizing(false);
      setActiveDemo(null);
    }
  }, [isBusy, onScan]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (isBusy) return;
      const directFile = event.clipboardData?.files?.[0];
      if (directFile && isSupportedImageFile(directFile)) {
        event.preventDefault();
        void processFile(directFile);
        return;
      }
      const items = event.clipboardData?.items;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.kind === "file") {
            const pastedFile = item.getAsFile();
            if (pastedFile && isSupportedImageFile(pastedFile)) {
              event.preventDefault();
              void processFile(pastedFile);
              return;
            }
          }
        }
      }
      setLocalError("Clipboard doesn't contain an image. Right-click a photo -> Copy image, then press Ctrl+V.");
    };

    const handleWindowDragOver = (event: globalThis.DragEvent) => {
      event.preventDefault();
      if (!isBusy) setIsDragging(true);
    };

    const handleWindowDrop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      setIsDragging(false);
      if (isBusy) return;
      const droppedFile = event.dataTransfer?.files?.[0];
      if (!droppedFile) {
        setLocalError("No local image file detected. Right-click the photo -> Copy image -> press Ctrl+V, or save it first.");
        return;
      }
      void processFile(droppedFile);
    };

    window.addEventListener("paste", handlePaste);
    window.addEventListener("dragover", handleWindowDragOver);
    window.addEventListener("drop", handleWindowDrop);
    return () => {
      window.removeEventListener("paste", handlePaste);
      window.removeEventListener("dragover", handleWindowDragOver);
      window.removeEventListener("drop", handleWindowDrop);
    };
  }, [isBusy, processFile]);

  const openFilePicker = () => {
    if (!isBusy) inputRef.current?.click();
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files?.[0];
    if (!droppedFile) {
      setLocalError("No local image file detected. Save the photo to your device first, or copy the image and press Ctrl+V here.");
      return;
    }
    void processFile(droppedFile);
  };

  const handleKeyboard = (event: KeyboardEvent<HTMLLabelElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openFilePicker();
    }
  };

  const visibleError = localError ?? error;
  const activeDemoTitle = DEMO_ROOMS.find((demo) => demo.id === activeDemo)?.title;

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-12 text-center sm:px-6 sm:py-20">
      <p className="mb-5 text-[11px] font-semibold uppercase tracking-[0.28em] text-[#B45309]">
        The anti-chat room studio
      </p>
      <h1 className="max-w-4xl font-serif text-4xl leading-[1.08] tracking-[-0.03em] text-[#1C1917] sm:text-6xl">
        Drop a room photo. Pull every piece straight to IKEA &amp; trusted stores
      </h1>
      <p className="mt-6 max-w-2xl text-base leading-7 text-[#6F675D]">
        Dovetail reads the room, locates each furnishing, and builds a shoppable editorial board with verified links and live prices, without a single chat bubble
      </p>

      <input
        id="dovetail-room-photo"
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={isBusy}
        onChange={(event) => {
          const selectedFile = event.target.files?.[0];
          event.target.value = "";
          if (selectedFile) void processFile(selectedFile);
        }}
      />

      <label
        htmlFor={isBusy ? undefined : "dovetail-room-photo"}
        tabIndex={isBusy ? -1 : 0}
        aria-label="Upload a room photo"
        aria-disabled={isBusy}
        onKeyDown={handleKeyboard}
        onDragEnter={(event) => { event.preventDefault(); event.stopPropagation(); if (!isBusy) setIsDragging(true); }}
        onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); if (!isBusy) setIsDragging(true); }}
        onDragLeave={(event) => { event.preventDefault(); event.stopPropagation(); setIsDragging(false); }}
        onDrop={handleDrop}
        className={`mt-10 flex min-h-[290px] w-full max-w-3xl flex-col items-center justify-center rounded-[28px] border border-dashed bg-white/70 px-6 py-12 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#B45309] focus-visible:ring-offset-4 sm:px-8 ${
          isDragging
            ? "border-[#B45309] bg-[#F7EDE2]"
            : "border-[#CFC5B6] hover:border-[#B45309] hover:bg-white"
        } ${isBusy ? "cursor-wait opacity-75" : "cursor-pointer"}`}
      >

        {isBusy && previewSrc ? (
          <img
            src={previewSrc}
            alt="Selected room preview"
            className="h-28 w-44 rounded-2xl border border-[#E7E2D8] object-cover shadow-sm"
          />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#F1EBE2] text-[#B45309]">
            {isBusy ? (
              <LoaderCircle className="h-7 w-7 animate-spin" aria-hidden="true" />
            ) : isDragging ? (
              <Upload className="h-7 w-7" aria-hidden="true" />
            ) : (
              <ImagePlus className="h-7 w-7" aria-hidden="true" />
            )}
          </div>
        )}

        <p className="mt-6 font-serif text-2xl text-[#1C1917]" aria-live="polite">
          {isResizing
            ? activeDemoTitle
              ? `Opening ${activeDemoTitle}…`
              : "Resizing your photo locally…"
            : isScanning
              ? "Reading the room and sourcing live prices…"
              : isDragging
                ? "Drop it right here"
                : "Drop your room photo here"}
        </p>
        <p className="mt-2 text-sm text-[#7A7166]">
          {isBusy ? "This usually takes a few moments." : "or click to browse your files · Ctrl+V to paste"}
        </p>
        {!isBusy && (
          <span className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-[#2F5233]">
            Build my room board <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </label>

      {visibleError && (
        <p role="alert" className="mt-5 max-w-2xl rounded-xl border border-[#E4B8A4] bg-[#FFF5F0] px-4 py-3 text-sm text-[#8C3B23]">
          {visibleError}
        </p>
      )}

      <div className="mt-10 w-full max-w-5xl">
        <p className="font-serif text-2xl text-[#1C1917]">Or try a curated room in one click</p>
        <p className="mt-2 text-xs leading-5 text-[#8A8075]">
          Local demo photo · real vision extraction · live Monid sourcing
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {DEMO_ROOMS.map((demo) => {
            const isActiveDemo = activeDemo === demo.id;
            return (
              <button
                key={demo.id}
                type="button"
                disabled={isBusy}
                onClick={() => void processDemo(demo)}
                className="group min-w-0 overflow-hidden rounded-[20px] border border-[#E7E2D8] bg-white text-left shadow-[0_10px_30px_rgba(28,25,23,0.04)] outline-none transition-all hover:-translate-y-0.5 hover:border-[#B45309] hover:shadow-[0_16px_35px_rgba(28,25,23,0.08)] focus-visible:ring-2 focus-visible:ring-[#B45309] disabled:cursor-wait disabled:opacity-60 disabled:hover:translate-y-0"
              >
                <span className="relative block overflow-hidden bg-[#EEE8DE]">
                  <img
                    src={demo.src}
                    alt={demo.alt}
                    loading="lazy"
                    className="h-44 w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  {isActiveDemo && (
                    <span className="absolute inset-0 flex items-center justify-center bg-[#FAF8F5]/70">
                      <LoaderCircle className="h-7 w-7 animate-spin text-[#B45309]" aria-hidden="true" />
                    </span>
                  )}
                </span>
                <span className="block p-4">
                  <span className="block font-serif text-xl leading-tight text-[#1C1917]">{demo.title}</span>
                  <span className="mt-2 block text-[11px] text-[#8A8075]">{demo.note}</span>
                  <span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#2F5233]">
                    {isActiveDemo ? "Opening room…" : "Scan this room"}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-6 text-xs leading-5 text-[#8A8075]">
        JPEG, PNG, or WebP · Resized locally to 1200px at 0.85 JPEG quality · Maximum input 20 MiB
      </p>
    </section>
  );
}
