import Link from "next/link";
import { MapPin, Radio, MessageSquare, Zap, ArrowRight } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

const STEPS = [
  {
    step: "01",
    title: "Choose your match radius",
    description:
      "Pick 1–50 km on the slider. MeZShip uses your live location fix to find nearby peers.",
    icon: MapPin,
  },
  {
    step: "02",
    title: "Enter the live radar queue",
    description:
      "Tap Start Matching to broadcast a temporary presence signal—coordinates are never saved.",
    icon: Radio,
  },
  {
    step: "03",
    title: "Chat 1-to-1 with a callsign",
    description:
      "Paired peers join a live WebSocket room with a pseudonymous callsign and approximate distance.",
    icon: MessageSquare,
  },
  {
    step: "04",
    title: "Wiped on disconnect",
    description:
      "Messages stay in volatile memory only and vanish as soon as you skip or end the chat.",
    icon: Zap,
  },
];

export default function HowItWorksPage() {
  return (
    <SubpageLayout>
      <div className="flex flex-col justify-between md:justify-center gap-3 sm:gap-6 h-full max-h-full animate-fade-in">
        <div className="space-y-1.5 sm:space-y-2.5 max-w-2xl shrink-0">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-[10px] sm:text-xs font-semibold">
            HOW IT WORKS
          </span>
          <h1 className="font-display text-xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-paper leading-tight">
            Spontaneous local conversations in four steps.
          </h1>
          <p className="text-xs sm:text-sm text-ash leading-snug sm:leading-relaxed">
            Fast, ephemeral 1-to-1 proximity chats without feeds, follower graphs, or message logs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-4 shrink-0">
          {STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="surface-card rounded-xl sm:rounded-2xl p-3 sm:p-5 flex flex-row md:flex-col items-start gap-3 sm:gap-2.5"
              >
                <div className="flex items-center justify-between md:w-full shrink-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
                    <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <span className="hidden md:inline font-mono text-xs font-semibold text-ash">
                    STEP {item.step}
                  </span>
                </div>
                <div className="min-w-0 space-y-0.5 sm:space-y-1">
                  <h2 className="font-display text-sm sm:text-base font-bold text-paper leading-tight">
                    <span className="md:hidden font-mono text-[11px] text-signal mr-1.5">
                      {item.step}.
                    </span>
                    {item.title}
                  </h2>
                  <p className="text-[11px] sm:text-sm text-ash leading-snug sm:leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="surface-card-wash rounded-xl sm:rounded-2xl p-3.5 sm:p-5 flex flex-row items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-paper truncate">
              Ready to meet someone nearby?
            </h2>
            <p className="hidden sm:block text-xs sm:text-sm text-ash">
              Set your radius and start a live proximity conversation right now.
            </p>
          </div>
          <Link
            href="/"
            className="btn-ptt px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-display font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <span>Start Matching</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
