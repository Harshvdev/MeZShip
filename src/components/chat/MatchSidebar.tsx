"use client";

import { useState, useEffect } from "react";
import { MapPin, Shield, Zap, User, RotateCcw, Flag, UserX } from "lucide-react";
import type { PartnerInfo } from "@/hooks/useChatSocket";
import { formatDistance } from "@/lib/distance";
import { ConfirmButton } from "./ConfirmButton";

interface MatchSidebarProps {
  partner: PartnerInfo | null;
  onSkip: () => void;
  onOpenReport: () => void;
  onOpenBlock: () => void;
  isPartnerLeft?: boolean;
}

export function MatchSidebar({
  partner,
  onSkip,
  onOpenReport,
  onOpenBlock,
  isPartnerLeft = false,
}: MatchSidebarProps) {
  const [matchSeconds, setMatchSeconds] = useState(0);

  useEffect(() => {
    setMatchSeconds(0);
    const timer = setInterval(() => {
      setMatchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [partner?.userId]);

  const mins = Math.floor(matchSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (matchSeconds % 60).toString().padStart(2, "0");

  return (
    <aside className="hidden lg:flex flex-col justify-between surface-card-wash rounded-2xl p-5 h-full overflow-hidden">
      {/* Header */}
      <div className="text-center space-y-1 pt-1">
        <h2 className="font-display text-xl font-bold text-paper">
          Match Found! 🎉
        </h2>
        <p className="text-xs text-ash">
          You&apos;re now chatting with someone nearby.
        </p>
      </div>

      {/* Center Avatar Halo (3 concentric rings matching Image 4 & 5) */}
      <div className="flex flex-col items-center justify-center my-3">
        <div className="relative w-32 h-32 rounded-full bg-signal/[0.04] flex items-center justify-center">
          <div className="w-24 h-24 rounded-full bg-signal/[0.08] flex items-center justify-center">
            <div className="relative w-16 h-16 rounded-full bg-surface border border-line shadow-sm flex items-center justify-center text-signal">
              <User className="w-7 h-7" />
              <span
                className={`absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-surface ${
                  isPartnerLeft ? "bg-alert" : "bg-signal"
                }`}
                title={isPartnerLeft ? "Disconnected" : "Online"}
              />
            </div>
          </div>
        </div>
        <span className="mt-1.5 font-mono text-[11px] text-ash">
          Session · {mins}:{secs}
        </span>
      </div>

      {/* Metadata List */}
      <div className="divide-y divide-line border-y border-line my-auto">
        <div className="py-2.5 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-signal/10 flex items-center justify-center text-signal shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <span className="text-xs sm:text-sm font-medium text-paper">
            {formatDistance(partner?.distanceMeters, partner?.hasPreciseDistance)} away
          </span>
        </div>

        <div className="py-2.5 flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-full bg-signal/10 flex items-center justify-center text-signal shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <span className="text-xs sm:text-sm font-medium text-paper truncate">
            {partner?.displayName || "Anonymous"}
          </span>
        </div>

        <div className="py-2.5 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-signal/10 flex items-center justify-center text-signal shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <span className="text-xs sm:text-sm font-medium text-paper">
            No chat history
          </span>
        </div>
      </div>

      {/* Bottom Actions */}
      <div className="flex items-center gap-2 pt-4">
        <ConfirmButton
          label="Find Another"
          confirmLabel="Confirm Skip"
          icon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
          confirmIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0 animate-pulse" />}
          onAction={onSkip}
          variant="skip"
          styleVariant="outline"
          className="flex-1 py-2.5 rounded-xl"
          title="Skip to next nearby peer [Esc]"
          confirmTitle="Click again to confirm skip"
        />

        <button
          type="button"
          onClick={onOpenReport}
          title="Report Peer"
          aria-label="Report Peer"
          className="p-2.5 rounded-xl bg-red-500/5 hover:bg-red-500/12 border border-red-500/20 text-red-600 dark:text-red-400 transition-colors shrink-0"
        >
          <Flag className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenBlock}
          title="Block Peer"
          aria-label="Block Peer"
          className="p-2.5 rounded-xl bg-surface hover:bg-surface-raised border border-line text-ash hover:text-alert transition-colors shrink-0"
        >
          <UserX className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
