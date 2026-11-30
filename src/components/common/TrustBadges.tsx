"use client";

import { Shield, MapPin, Zap } from "lucide-react";

interface TrustBadgesProps {
  variant?: "desktop" | "mobile";
}

const BADGES = [
  {
    id: "PSEUDO",
    title: "Anonymous",
    desc: "Random callsign, no public profile.",
    mobileDesc: "Random callsign, no public profile.",
    icon: Shield,
  },
  {
    id: "PROX",
    title: "Proximity-based",
    desc: "Match with people within your chosen radius.",
    mobileDesc: "Match with people within your radius.",
    icon: MapPin,
  },
  {
    id: "VOLATILE",
    title: "No history",
    desc: "Chats aren't saved. Everything is wiped on disconnect.",
    mobileDesc: "Chats are wiped when you disconnect.",
    icon: Zap,
  },
];

export function TrustBadges({ variant = "desktop" }: TrustBadgesProps) {
  if (variant === "mobile") {
    return (
      <div className="space-y-2 w-full">
        {BADGES.map((b) => {
          const Icon = b.icon;
          return (
            <div key={b.id} className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-paper font-display leading-tight">
                  {b.title}
                </div>
                <div className="text-[11px] text-ash leading-tight">
                  {b.mobileDesc}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
      {BADGES.map((b) => {
        const Icon = b.icon;
        return (
          <div
            key={b.id}
            className="surface-card rounded-2xl p-4 sm:p-5 flex items-start gap-3.5 transition-all duration-200 hover:border-signal/35 group"
          >
            <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal group-hover:bg-signal group-hover:text-on-signal transition-colors shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-paper font-display tracking-tight mb-0.5">
                {b.title}
              </div>
              <div className="text-xs text-ash leading-relaxed">
                {b.desc}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
