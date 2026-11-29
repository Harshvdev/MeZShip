import Link from "next/link";
import { Radio, Cpu, Compass, ArrowRight } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

export default function AboutPage() {
  return (
    <SubpageLayout>
      <div className="space-y-8 animate-fade-in">
        <div className="space-y-3 max-w-2xl">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-xs font-semibold">
            ABOUT MEZSHIP
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-paper">
            Real-time conversations anchored to where you actually are.
          </h1>
          <p className="text-sm sm:text-base text-ash leading-relaxed">
            Most online chat apps connect you with people thousands of miles away—or force you to curate a permanent profile first. MeZShip brings back spontaneous conversations with people in your own neighborhood or campus.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="surface-card rounded-2xl p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
              <Compass className="w-5 h-5" />
            </div>
            <h2 className="font-display text-base font-bold text-paper">
              Local-First Matching
            </h2>
            <p className="text-xs sm:text-sm text-ash leading-relaxed">
              Adjust your search scope from 1 km for hyper-local campus or cafe chats up to 50 km across your metro area.
            </p>
          </div>

          <div className="surface-card rounded-2xl p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
              <Cpu className="w-5 h-5" />
            </div>
            <h2 className="font-display text-base font-bold text-paper">
              Edge WebSocket Rooms
            </h2>
            <p className="text-xs sm:text-sm text-ash leading-relaxed">
              Matchmaking and messaging run on low-latency edge Durable Objects so messages stay in RAM and vanish when the room closes.
            </p>
          </div>

          <div className="surface-card rounded-2xl p-5 space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal">
              <Radio className="w-5 h-5" />
            </div>
            <h2 className="font-display text-base font-bold text-paper">
              Zero Noise
            </h2>
            <p className="text-xs sm:text-sm text-ash leading-relaxed">
              No algorithms, no infinite feeds, and no chat archives—just a direct, live conversation with someone nearby.
            </p>
          </div>
        </div>

        <div className="surface-card-wash rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-paper">
              See who&apos;s nearby
            </h2>
            <p className="text-sm text-ash">
              Jump back to the home screen to set your radius and start matching.
            </p>
          </div>
          <Link
            href="/"
            className="btn-ptt px-5 py-3 rounded-xl font-display font-semibold text-sm inline-flex items-center justify-center gap-2 shrink-0"
          >
            <span>Open MeZShip</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
