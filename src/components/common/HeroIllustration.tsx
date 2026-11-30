"use client";

import { MapPin, Users } from "lucide-react";

interface HeroIllustrationProps {
  compact?: boolean;
}

export function HeroIllustration({ compact = false }: HeroIllustrationProps) {
  return (
    <div
      className={`relative mx-auto select-none pointer-events-none ${
        compact ? "w-[216px] h-[112px]" : "w-[340px] xl:w-[380px] h-[232px] xl:h-[252px]"
      }`}
      aria-hidden="true"
    >
      {/* Soft organic mint backdrop blob + 3 clear burst lines */}
      <svg viewBox="0 0 360 240" fill="none" className="absolute inset-0 w-full h-full">
        <path
          d="M58 76C86 24 166 8 230 28C296 48 334 106 312 160C290 212 204 232 122 216C50 202 26 136 58 76Z"
          fill="var(--signal-glow)"
        />
        {/* 3 accent burst lines positioned cleanly above-left of the green bubble */}
        <g stroke="#24BF78" strokeWidth="4.5" strokeLinecap="round" opacity="0.88">
          <line x1="78" y1="16" x2="84" y2="34" />
          <line x1="48" y1="30" x2="64" y2="43" />
          <line x1="30" y1="56" x2="48" y2="59" />
        </g>
      </svg>

      {/* Left soft mint-green chat bubble card with clean SVG tail */}
      <div
        className={`absolute rounded-[20px] bg-gradient-to-br from-[#78ECB2] to-[#34C982] flex items-center justify-center ${
          compact
            ? "left-7 top-6 w-[88px] h-[56px] -rotate-6"
            : "left-6 top-16 w-[134px] h-[94px] -rotate-6"
        }`}
        style={{ boxShadow: "0 16px 32px -12px rgba(52, 201, 130, 0.45)" }}
      >
        <div className="flex items-center gap-1.5">
          <span className={`${compact ? "w-2 h-2" : "w-2.5 h-2.5"} rounded-full bg-white`} />
          <span className={`${compact ? "w-2 h-2" : "w-2.5 h-2.5"} rounded-full bg-white`} />
          <span className={`${compact ? "w-2 h-2" : "w-2.5 h-2.5"} rounded-full bg-white`} />
        </div>
        <svg
          viewBox="0 0 24 18"
          fill="none"
          className={`absolute -bottom-3 left-5 ${compact ? "w-3.5 h-2.5" : "w-5 h-4"}`}
        >
          <path d="M2 0L20 0L4 16Z" fill="#34C982" />
        </svg>
      </div>

      {/* Top-right floating location card */}
      <div
        className={`absolute surface-card rounded-[20px] flex items-center justify-center rotate-6 ${
          compact
            ? "right-6 top-2 w-[82px] h-[54px]"
            : "right-10 top-4 w-[126px] h-[86px]"
        }`}
      >
        <MapPin className={`${compact ? "w-5 h-5" : "w-8 h-8"} text-signal`} strokeWidth={2} />
      </div>

      {/* Bottom-right floating users card (desktop) */}
      {!compact && (
        <div className="absolute surface-card rounded-[22px] flex items-center justify-center -rotate-6 right-5 bottom-2 w-[132px] h-[92px]">
          <Users className="w-9 h-9 text-signal" strokeWidth={1.9} />
        </div>
      )}
    </div>
  );
}
