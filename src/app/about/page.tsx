import Link from "next/link";
import { Radio, Cpu, Compass, ArrowRight } from "lucide-react";
import { SubpageLayout } from "@/components/common/SubpageLayout";

export default function AboutPage() {
  return (
    <SubpageLayout>
      <div className="flex flex-col justify-between md:justify-center gap-3 sm:gap-6 h-full max-h-full animate-fade-in">
        <div className="space-y-1.5 sm:space-y-2.5 max-w-2xl shrink-0">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-signal/10 border border-signal/20 text-signal font-mono text-[10px] sm:text-xs font-semibold">
            ABOUT MEZSHIP
          </span>
          <h1 className="font-display text-xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-paper leading-tight">
            Real-time conversations anchored to where you are.
          </h1>
          <p className="text-xs sm:text-sm text-ash leading-snug sm:leading-relaxed">
            MeZShip brings back spontaneous 1-to-1 conversations with people in your own neighborhood or campus—no profiles or chat archives.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-4 shrink-0">
          <div className="surface-card rounded-xl sm:rounded-2xl p-3 sm:p-5 flex md:flex-col items-start gap-3 sm:gap-2.5">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal shrink-0">
              <Compass className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="space-y-0.5 sm:space-y-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-paper">
                Local-First Matching
              </h2>
              <p className="text-[11px] sm:text-sm text-ash leading-snug sm:leading-relaxed">
                Adjust your search scope from 1 km for campus chats up to 50 km across your metro area.
              </p>
            </div>
          </div>

          <div className="surface-card rounded-xl sm:rounded-2xl p-3 sm:p-5 flex md:flex-col items-start gap-3 sm:gap-2.5">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal shrink-0">
              <Cpu className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="space-y-0.5 sm:space-y-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-paper">
                Edge WebSocket Rooms
              </h2>
              <p className="text-[11px] sm:text-sm text-ash leading-snug sm:leading-relaxed">
                Low-latency edge rooms keep active messages in volatile RAM until disconnect.
              </p>
            </div>
          </div>

          <div className="surface-card rounded-xl sm:rounded-2xl p-3 sm:p-5 flex md:flex-col items-start gap-3 sm:gap-2.5">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-signal/10 border border-signal/15 flex items-center justify-center text-signal shrink-0">
              <Radio className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="space-y-0.5 sm:space-y-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-paper">
                Zero Noise
              </h2>
              <p className="text-[11px] sm:text-sm text-ash leading-snug sm:leading-relaxed">
                No algorithms, infinite feeds, or chat archives—just a live local conversation.
              </p>
            </div>
          </div>
        </div>

        <div className="surface-card-wash rounded-xl sm:rounded-2xl p-3.5 sm:p-5 flex flex-row items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-paper truncate">
              See who&apos;s nearby
            </h2>
            <p className="hidden sm:block text-xs sm:text-sm text-ash">
              Jump back to the home screen to set your radius and start matching.
            </p>
          </div>
          <Link
            href="/"
            className="btn-ptt px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-display font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <span>Open MeZShip</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </Link>
        </div>
      </div>
    </SubpageLayout>
  );
}
