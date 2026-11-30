import Link from "next/link";
import { Shield, MapPinOff, UserX, Flag, RotateCcw, Lock } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

const SAFETY_PILLARS = [
  {
    title: "Approximate distance",
    description: "Raw coordinates are never exposed; peers only see fuzzed distance.",
    icon: MapPinOff,
  },
  {
    title: "Random callsigns",
    description: "No public profiles, bios, or friend lists—just a volatile pseudonym.",
    icon: Shield,
  },
  {
    title: "One-tap Block & Skip",
    description: "End or skip anytime; blocked peers are permanently excluded.",
    icon: UserX,
  },
  {
    title: "Auto moderation",
    description: "Distinct community reports trigger automated account suspension.",
    icon: Flag,
  },
  {
    title: "24h audit window",
    description: "Temporary local history lets you report or block recent peers.",
    icon: RotateCcw,
  },
  {
    title: "Volatile RAM chat",
    description: "Messages exist in memory only and are wiped on disconnect.",
    icon: Lock,
  },
];

export default function SafetyPage() {
  return (
    <SubpageLayout>
      <div className="flex flex-col justify-between md:justify-center gap-3 sm:gap-6 h-full max-h-full animate-fade-in">
        <div className="space-y-1.5 sm:space-y-2.5 max-w-2xl shrink-0">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-[10px] sm:text-xs font-semibold">
            SAFETY &amp; PRIVACY
          </span>
          <h1 className="font-display text-xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-paper leading-tight">
            Spontaneous chat without exposing who you are.
          </h1>
          <p className="text-xs sm:text-sm text-ash leading-snug sm:leading-relaxed">
            Fuzzed proximity matching, pseudonymous callsigns, and instant moderation controls.
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-4 shrink-0">
          {SAFETY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="surface-card rounded-xl sm:rounded-2xl p-2.5 sm:p-4 flex flex-col gap-1.5 sm:gap-2.5"
              >
                <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal shrink-0">
                  <Icon className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                </div>
                <h2 className="font-display text-xs sm:text-sm font-bold text-paper leading-tight">
                  {item.title}
                </h2>
                <p className="text-[11px] sm:text-xs text-ash leading-snug sm:leading-relaxed">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        <div className="surface-card rounded-xl sm:rounded-2xl p-3.5 sm:p-5 flex flex-row items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-paper truncate">
              Manage callsign &amp; blocks
            </h2>
            <p className="hidden sm:block text-xs sm:text-sm text-ash">
              Update your pseudonym, display theme, or block list in Settings.
            </p>
          </div>
          <Link
            href="/"
            className="px-4 py-2 rounded-xl bg-surface-raised hover:bg-surface border border-line-bright font-display font-semibold text-xs sm:text-sm text-paper inline-flex items-center justify-center shrink-0 transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
