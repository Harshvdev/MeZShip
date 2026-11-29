import Link from "next/link";
import { MapPin, Radio, MessageSquare, Zap, ArrowRight } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

const STEPS = [
  {
    step: "01",
    title: "Choose your match radius",
    description:
      "Pick any distance between 1 km and 50 km using the radius slider. MeZShip uses your browser's live location fix to find peers within that range.",
    icon: MapPin,
  },
  {
    step: "02",
    title: "Enter the live radar queue",
    description:
      "Tap Start Matching to broadcast a temporary presence signal. Your exact coordinates are never stored on disk or shared with anyone.",
    icon: Radio,
  },
  {
    step: "03",
    title: "Chat 1-to-1 with a callsign",
    description:
      "When someone nearby is searching within overlapping range, you're paired instantly in a live WebSocket room with your pseudonymous callsign and approximate distance.",
    icon: MessageSquare,
  },
  {
    step: "04",
    title: "Wiped on disconnect",
    description:
      "Messages live only in volatile memory while the conversation is active. Hit Find Another or End Chat anytime—once disconnected, the session disappears.",
    icon: Zap,
  },
];

export default function HowItWorksPage() {
  return (
    <SubpageLayout>
      <div className="space-y-8 animate-fade-in">
        <div className="space-y-3 max-w-2xl">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-xs font-semibold">
            HOW IT WORKS
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-paper">
            Spontaneous local conversations in four steps.
          </h1>
          <p className="text-sm sm:text-base text-ash leading-relaxed">
            MeZShip pairs people physically nearby for fast, ephemeral 1-to-1 chats without feeds, follower graphs, or permanent message logs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="surface-card rounded-2xl p-5 sm:p-6 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="font-mono text-xs font-semibold text-ash">
                    STEP {item.step}
                  </span>
                </div>
                <h2 className="font-display text-lg font-bold text-paper">
                  {item.title}
                </h2>
                <p className="text-sm text-ash leading-relaxed">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        <div className="surface-card-wash rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-paper">
              Ready to meet someone nearby?
            </h2>
            <p className="text-sm text-ash">
              Set your radius and start a live proximity conversation right now.
            </p>
          </div>
          <Link
            href="/"
            className="btn-ptt px-5 py-3 rounded-xl font-display font-semibold text-sm inline-flex items-center justify-center gap-2 shrink-0"
          >
            <span>Start Matching</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
