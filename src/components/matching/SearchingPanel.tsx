"use client";

import { useState, useEffect, type CSSProperties } from "react";
import { MapPin, Shield, Zap, Users, Radio, ArrowLeft } from "lucide-react";

interface SearchingPanelProps {
  mode: "searching" | "paused";
  radiusKm: number;
  onRadiusChange: (km: number) => void;
  onStartMatching: () => void;
  onCancel: () => void;
  onBackHome: () => void;
  isPartnerSkipped?: boolean;
  isSearchTimedOut?: boolean;
  endReason?: "skip" | "leave" | "disconnect" | "inactivity" | null;
  disconnectNotice?: string | null;
}

const QUICK_RADIUS_KM = [1, 5, 10, 25, 50];

export function SearchingPanel({
  mode,
  radiusKm,
  onRadiusChange,
  onStartMatching,
  onCancel,
  onBackHome,
  isPartnerSkipped = false,
  isSearchTimedOut = false,
  endReason = null,
  disconnectNotice = null,
}: SearchingPanelProps) {
  const [searchSeconds, setSearchSeconds] = useState(0);

  useEffect(() => {
    if (mode !== "searching") {
      setSearchSeconds(0);
      return;
    }
    const interval = setInterval(() => {
      setSearchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [mode]);

  const mins = Math.floor(searchSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (searchSeconds % 60).toString().padStart(2, "0");

  const progressPercent = ((radiusKm - 1) / 49) * 100;
  const sliderStyle = {
    "--slider-progress": `${progressPercent}%`,
  } as CSSProperties;

  return (
    <div className="flex-1 min-h-0 w-full grid grid-cols-1 lg:grid-cols-[400px_1fr] xl:grid-cols-[420px_1fr] gap-5 items-stretch animate-fade-in">
      {/* Left Card: Searching Radar OR Cancelled/Paused Options */}
      <div className="surface-card-wash rounded-2xl p-4 sm:p-6 flex flex-col items-center justify-between text-center max-w-md w-full mx-auto lg:max-w-none overflow-hidden min-h-0">
        {mode === "searching" ? (
          <>
            {disconnectNotice && (
              <div className="w-full px-3 py-2 rounded-xl bg-alert/10 border border-alert/25 flex items-center justify-center gap-2 text-[11px] sm:text-xs font-mono text-alert shrink-0 animate-fade-in">
                <span className="w-1.5 h-1.5 rounded-full bg-alert shrink-0" />
                <span className="truncate">{disconnectNotice}</span>
              </div>
            )}
            {/* Concentric Radar Graphic (4 rings matching Image 3) */}
            <div className="relative w-44 h-44 sm:w-56 sm:h-56 lg:w-64 lg:h-64 flex items-center justify-center my-auto shrink-0">
              <svg viewBox="0 0 260 260" className="w-full h-full overflow-visible">
                <defs>
                  <linearGradient id="searchSweepGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.4" />
                    <stop offset="55%" stopColor="var(--signal)" stopOpacity="0.1" />
                    <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
                  </linearGradient>
                  <radialGradient id="searchInnerFill" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="var(--signal)" stopOpacity="0.03" />
                  </radialGradient>
                </defs>

                <circle
                  cx="130"
                  cy="130"
                  r="124"
                  fill="none"
                  stroke="var(--radar-ring-outer)"
                  strokeWidth="1"
                />
                <circle
                  cx="130"
                  cy="130"
                  r="98"
                  fill="url(#searchInnerFill)"
                  stroke="var(--signal-dim)"
                  strokeWidth="1.2"
                />
                <circle
                  cx="130"
                  cy="130"
                  r="70"
                  fill="none"
                  stroke="var(--signal-dim)"
                  strokeWidth="1.2"
                />
                <circle
                  cx="130"
                  cy="130"
                  r="42"
                  fill="none"
                  stroke="var(--signal-dim)"
                  strokeWidth="1.2"
                />

                <g className="origin-[130px_130px] animate-sweep-searching">
                  <path
                    d="M 130 130 L 130 6 A 124 124 0 0 1 218 42 Z"
                    fill="url(#searchSweepGrad)"
                  />
                  <line
                    x1="130"
                    y1="130"
                    x2="200"
                    y2="60"
                    stroke="var(--signal)"
                    strokeWidth="2"
                    strokeOpacity="0.65"
                    strokeLinecap="round"
                  />
                  <circle cx="200" cy="60" r="4.5" fill="var(--signal)" />
                </g>
              </svg>

              {/* Center User Icon */}
              <div className="absolute w-14 h-14 rounded-full bg-surface border border-line shadow-md flex items-center justify-center text-signal">
                <Users className="w-6 h-6" />
              </div>
            </div>

            {/* Status Copy */}
            <div className="space-y-1.5 mt-2">
              <h2 className="font-display text-xl font-bold text-paper">
                Finding someone nearby...
              </h2>
              <p className="text-xs sm:text-sm text-ash">
                Looking for a match within <span className="font-semibold text-paper">{radiusKm} km</span>
              </p>
              <p className="font-mono text-[11px] text-ash/80">
                Elapsed · <span className="text-signal font-medium">{mins}:{secs}</span>
                <span className="text-ash/60"> / 02:00</span>
              </p>
              {searchSeconds >= 10 && (
                <p className="font-mono text-[11px] text-ash/90 pt-0.5 animate-fade-in">
                  No signal yet — try widening your radius.
                </p>
              )}
            </div>

            {/* 3 Mini Status Pills + Cancel */}
            <div className="w-full space-y-3 mt-5">
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                <div className="rounded-xl bg-surface/95 border border-line px-2 sm:px-2.5 py-2 flex flex-col sm:flex-row items-center text-center sm:text-left gap-1 sm:gap-2 shadow-2xs min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-signal shrink-0" />
                  <div className="min-w-0 max-w-full">
                    <div className="text-[10px] text-ash leading-tight whitespace-nowrap">Radius</div>
                    <div className="text-xs font-semibold text-paper whitespace-nowrap">{radiusKm} km</div>
                  </div>
                </div>

                <div className="rounded-xl bg-surface/95 border border-line px-2 sm:px-2.5 py-2 flex flex-col sm:flex-row items-center text-center sm:text-left gap-1 sm:gap-2 shadow-2xs min-w-0">
                  <Shield className="w-3.5 h-3.5 text-signal shrink-0" />
                  <div className="min-w-0 max-w-full">
                    <div className="text-[10px] text-ash leading-tight whitespace-nowrap">Anonymous</div>
                    <div className="text-xs font-semibold text-paper whitespace-nowrap">On</div>
                  </div>
                </div>

                <div className="rounded-xl bg-surface/95 border border-line px-2 sm:px-2.5 py-2 flex flex-col sm:flex-row items-center text-center sm:text-left gap-1 sm:gap-2 shadow-2xs min-w-0">
                  <Zap className="w-3.5 h-3.5 text-signal shrink-0" />
                  <div className="min-w-0 max-w-full">
                    <div className="text-[10px] text-ash leading-tight whitespace-nowrap">No history</div>
                    <div className="text-xs font-semibold text-paper whitespace-nowrap">On</div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onCancel}
                className="w-full py-2.5 px-4 rounded-xl bg-surface hover:bg-surface-raised border border-line-bright text-paper font-display font-semibold text-sm transition-colors shadow-xs"
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          /* Paused / Cancelled Search Options (stays on left card with radius adjustment) */
          <div className="w-full flex-1 min-h-0 flex flex-col justify-between gap-3 sm:gap-4 py-0.5">
            <div className="space-y-1.5 pt-1">
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-signal/10 border border-signal/20 text-signal flex items-center justify-center mx-auto">
                <Radio className="w-5 h-5 sm:w-7 sm:h-7" />
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-paper pt-0.5">
                {isSearchTimedOut
                  ? "No Match Found"
                  : endReason === "inactivity"
                  ? "Chat Timed Out"
                  : isPartnerSkipped
                  ? "Match Ended"
                  : "Search Paused"}
              </h2>
              <p className="text-xs sm:text-sm text-ash leading-snug">
                {isSearchTimedOut
                  ? "Search timed out after 2 minutes. Widen your radius and try again."
                  : endReason === "inactivity"
                  ? "Session closed after 3 minutes of inactivity. Adjust your radius to match again."
                  : isPartnerSkipped
                  ? "Previous peer left. Adjust your radius and search again."
                  : "Adjust your proximity radius before starting a new search."}
              </p>
            </div>

            {/* Radius Adjustment Card */}
            <div className="w-full rounded-2xl bg-surface border border-line p-3 sm:p-4 space-y-2 text-left shadow-xs">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="workspace-radius-slider"
                  className="font-display text-sm font-semibold text-paper flex items-center gap-2"
                >
                  <MapPin className="w-4 h-4 text-signal" />
                  <span>Match Radius</span>
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-surface-raised border border-line font-display text-xs font-bold text-paper">
                  {radiusKm} km
                </span>
              </div>

              <input
                id="workspace-radius-slider"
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

              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                {QUICK_RADIUS_KM.map((km) => {
                  const active = radiusKm === km;
                  return (
                    <button
                      key={km}
                      type="button"
                      onClick={() => onRadiusChange(km)}
                      className={`flex-1 min-w-[46px] py-1 px-2 rounded-lg font-mono text-[11px] font-medium border transition-colors ${
                        active
                          ? "bg-signal text-on-signal border-signal font-bold"
                          : "bg-surface-raised hover:bg-surface border-line text-ash hover:text-paper"
                      }`}
                    >
                      {km}km
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status Summary + Actions */}
            <div className="w-full space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-surface-raised/85 border border-line px-3 py-2 flex items-center gap-2 text-left">
                  <Shield className="w-3.5 h-3.5 text-signal shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-ash leading-tight">Anonymous</div>
                    <div className="text-xs font-semibold text-paper">On</div>
                  </div>
                </div>
                <div className="rounded-xl bg-surface-raised/85 border border-line px-3 py-2 flex items-center gap-2 text-left">
                  <Zap className="w-3.5 h-3.5 text-signal shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-ash leading-tight">No history</div>
                    <div className="text-xs font-semibold text-paper">On</div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onStartMatching}
                className="btn-ptt w-full py-3 px-4 rounded-xl font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-sm"
              >
                <Radio className="w-4 h-4" />
                <span>Start Matching ({radiusKm} km)</span>
              </button>

              <button
                type="button"
                onClick={onBackHome}
                className="w-full py-2 px-3 rounded-xl text-xs font-medium text-ash hover:text-paper hover:bg-surface-raised/70 transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Home</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right Card: Chat Placeholder (Desktop) */}
      <div className="hidden lg:flex surface-card rounded-2xl flex-col items-center justify-center p-8 text-center">
        <div className="relative w-24 h-20 mb-4 flex items-center justify-center" aria-hidden="true">
          <svg viewBox="0 0 100 30" className="absolute -top-4 left-1/2 -translate-x-1/2 w-16 h-6" fill="none">
            <g stroke="#22C57E" strokeWidth="2.5" strokeLinecap="round" opacity="0.75">
              <line x1="36" y1="22" x2="28" y2="8" />
              <line x1="50" y1="20" x2="50" y2="4" />
              <line x1="64" y1="22" x2="72" y2="8" />
            </g>
          </svg>
          <div className="absolute right-1 top-2 w-12 h-9 rounded-xl bg-surface-raised border border-line flex items-center justify-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-ash/45" />
            <span className="w-1.5 h-1.5 rounded-full bg-ash/45" />
            <span className="w-1.5 h-1.5 rounded-full bg-ash/45" />
          </div>
          <div className="absolute left-1 bottom-1 w-14 h-10 rounded-xl bg-gradient-to-br from-[#65E5A5] to-[#27C27C] flex items-center justify-center gap-1 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
          </div>
        </div>

        <h3 className="font-display text-lg font-bold text-paper mb-1.5">
          Chat will start here
        </h3>
        <p className="text-xs sm:text-sm text-ash max-w-xs leading-relaxed">
          Once we find a match, you can start chatting instantly. Both sides are anonymous.
        </p>
      </div>
    </div>
  );
}
