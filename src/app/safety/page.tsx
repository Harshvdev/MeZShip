import Link from "next/link";
import { Shield, MapPinOff, UserX, Flag, RotateCcw, Lock } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

const SAFETY_PILLARS = [
  {
    title: "Approximate distance only",
    description:
      "Your raw GPS latitude and longitude are never exposed to other users or written to long-term logs. Matched peers only see a fuzzed distance estimate.",
    icon: MapPinOff,
  },
  {
    title: "Pseudonymous callsigns",
    description:
      "You appear only as a custom or randomly generated callsign (like BlueFox482). There are no public profiles, bios, or friend lists.",
    icon: Shield,
  },
  {
    title: "One-tap Block & Skip",
    description:
      "Leave or skip any conversation immediately with double-tap confirm protection. Blocking a peer permanently excludes them from future matches.",
    icon: UserX,
  },
  {
    title: "Automated community moderation",
    description:
      "Reporting abusive behavior logs a safety incident. Accounts accumulating distinct community reports are automatically suspended.",
    icon: Flag,
  },
  {
    title: "24-hour audit window",
    description:
      "Even after ending a chat, your browser retains a temporary local connection list for 24 hours so you can still report or block a recent peer if needed.",
    icon: RotateCcw,
  },
  {
    title: "Volatile RAM messaging",
    description:
      "Active chat messages stay in transient memory only for the duration of the WebSocket session and are never persisted as chat history.",
    icon: Lock,
  },
];

export default function SafetyPage() {
  return (
    <SubpageLayout>
      <div className="space-y-8 animate-fade-in">
        <div className="space-y-3 max-w-2xl">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-xs font-semibold">
            SAFETY & PRIVACY
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-paper">
            Designed for spontaneous chat without exposing who you are.
          </h1>
          <p className="text-sm sm:text-base text-ash leading-relaxed">
            Built-in privacy defaults, fuzzed proximity matching, and instant moderation controls keep local conversations safe and ephemeral.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {SAFETY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="surface-card rounded-2xl p-5 flex flex-col gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
                  <Icon className="w-5 h-5" />
                </div>
                <h2 className="font-display text-base font-bold text-paper">
                  {item.title}
                </h2>
                <p className="text-xs sm:text-sm text-ash leading-relaxed">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        <div className="surface-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-paper">
              Manage your callsign & block list
            </h2>
            <p className="text-sm text-ash">
              Update your pseudonym, theme preference, or unblocked peers anytime from Callsign &amp; Settings.
            </p>
          </div>
          <Link
            href="/"
            className="px-5 py-2.5 rounded-xl bg-surface-raised hover:bg-surface border border-line-bright font-display font-semibold text-sm text-paper inline-flex items-center justify-center shrink-0 transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
