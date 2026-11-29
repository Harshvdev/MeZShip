"use client";

import type { CSSProperties } from "react";
import { Radio, RotateCcw, LogOut } from "lucide-react";

interface MatchRadiusBarProps {
  radiusKm: number;
  onRadiusChange: (km: number) => void;
  onStartMatching: () => void;
  onResetState?: () => void;
  isPartnerSkipped?: boolean;
}

export function MatchRadiusBar({
  radiusKm,
  onRadiusChange,
  onStartMatching,
  onResetState,
  isPartnerSkipped = false,
}: MatchRadiusBarProps) {
  const progressPercent = ((radiusKm - 1) / 49) * 100;
  const sliderStyle = {
    "--slider-progress": `${progressPercent}%`,
  } as CSSProperties;

  return (
    <div className="w-full space-y-3">
      {/* Desktop Single-Row Card */}
      <div className="hidden md:flex items-center gap-5 surface-card rounded-2xl px-6 py-3.5">
        <label
          htmlFor="match-radius-desktop"
          className="font-display text-sm font-semibold text-paper whitespace-nowrap shrink-0"
        >
          Match Radius
        </label>

        <div className="flex-1 flex items-center">
          <input
            id="match-radius-desktop"
            type="range"
            min={1}
            max={50}
            step={1}
            value={radiusKm}
            aria-valuetext={`${radiusKm} km`}
            onChange={(e) => onRadiusChange(parseInt(e.target.value, 10))}
            style={sliderStyle}
            className="mez-range-slider"
          />
        </div>

        <span className="px-3.5 py-1.5 rounded-lg bg-surface-raised border border-line font-display text-sm font-semibold text-paper whitespace-nowrap shrink-0 min-w-[68px] text-center">
          {radiusKm} km
        </span>

        <div className="h-7 w-px bg-line shrink-0" aria-hidden="true" />

        <div className="flex items-center gap-2 shrink-0">
          {isPartnerSkipped && onResetState && (
            <button
              type="button"
              onClick={onResetState}
              title="Reset to idle"
              className="p-2.5 rounded-xl border border-line bg-surface hover:bg-surface-raised text-ash hover:text-paper transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onStartMatching}
            className="btn-ptt px-6 py-2.5 rounded-xl font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-sm whitespace-nowrap"
          >
            {isPartnerSkipped ? (
              <>
                <RotateCcw className="w-4 h-4" />
                <span>Match Next Peer</span>
              </>
            ) : (
              <>
                <Radio className="w-4 h-4" />
                <span>Start Matching</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Stacked Card + CTA */}
      <div className="md:hidden space-y-3">
        <div className="surface-card rounded-2xl px-4 py-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="match-radius-mobile"
              className="font-display text-sm font-medium text-paper"
            >
              Match Radius
            </label>
            <span className="font-display text-sm font-bold text-paper">
              {radiusKm} km
            </span>
          </div>
          <input
            id="match-radius-mobile"
            type="range"
            min={1}
            max={50}
            step={1}
            value={radiusKm}
            aria-valuetext={`${radiusKm} km`}
            onChange={(e) => onRadiusChange(parseInt(e.target.value, 10))}
            style={sliderStyle}
            className="mez-range-slider"
          />
        </div>

        <div className="flex items-center gap-2">
          {isPartnerSkipped && onResetState && (
            <button
              type="button"
              onClick={onResetState}
              aria-label="Reset to idle"
              className="p-3.5 rounded-xl border border-line bg-surface hover:bg-surface-raised text-ash hover:text-paper transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onStartMatching}
            className="btn-ptt flex-1 py-3.5 px-5 rounded-xl font-display font-semibold text-base flex items-center justify-center gap-2 shadow-md"
          >
            {isPartnerSkipped ? (
              <>
                <RotateCcw className="w-4.5 h-4.5" />
                <span>Match Next Peer ({radiusKm} km)</span>
              </>
            ) : (
              <>
                <Radio className="w-4.5 h-4.5" />
                <span>Start Matching</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
