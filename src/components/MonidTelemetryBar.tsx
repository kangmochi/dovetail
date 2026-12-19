"use client";

import { Activity, CheckCircle2, LoaderCircle } from "lucide-react";

import type { MonidTelemetry } from "@/lib/types";

interface MonidTelemetryBarProps {
  isScanning: boolean;
  telemetry?: MonidTelemetry;
  activity?: string | null;
  error?: string | null;
}

export default function MonidTelemetryBar({
  isScanning,
  telemetry,
  activity,
  error,
}: MonidTelemetryBarProps) {
  if (isScanning || activity) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-[#E7E2D8] bg-white px-4 py-3 text-sm text-[#5F564C] shadow-sm">
        <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-[#B45309]" aria-hidden="true" />
        <span className="dovetail-soft-pulse">
          {activity ?? "Monid sourcing live prices across IKEA, Wayfair, West Elm..."}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-[#E4B8A4] bg-[#FFF5F0] px-4 py-3 text-sm text-[#8C3B23]">
        {error}
      </div>
    );
  }

  if (!telemetry) return null;

  return (
    <div className="rounded-2xl border border-[#E7E2D8] bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#5F564C]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#2F5233]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Powered by Monid
        </span>
        <span aria-hidden="true">·</span>
        <span>{telemetry.totalCalls} live calls</span>
        <span aria-hidden="true">·</span>
        <span>{telemetry.trustedStoreCount} trusted stores</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono text-[#1C1917]">
          ${telemetry.estimatedCostUsd.toFixed(4)}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {telemetry.toolsUsed.map((tool) => (
          <span
            key={tool}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#F3EFE8] px-2.5 py-1 font-mono text-[10px] text-[#6A6157]"
          >
            <Activity className="h-3 w-3 text-[#B45309]" aria-hidden="true" />
            {tool}
          </span>
        ))}
        <span className="inline-flex items-center rounded-full bg-[#F3EFE8] px-2.5 py-1 text-[10px] text-[#6A6157]">
          {(telemetry.durationMs / 1000).toFixed(1)}s sourcing
        </span>
      </div>
    </div>
  );
}
