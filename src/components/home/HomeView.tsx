"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/Navbar";
import { HeroIllustration } from "@/components/common/HeroIllustration";
import { TrustBadges } from "@/components/common/TrustBadges";
import { MatchRadiusBar } from "@/components/matching/MatchRadiusBar";
import { SearchingPanel } from "@/components/matching/SearchingPanel";
import { MatchSidebar } from "@/components/chat/MatchSidebar";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ReportModal } from "@/components/modals/ReportModal";
import { BlockConfirmModal } from "@/components/modals/BlockConfirmModal";
import { SettingsModal } from "@/components/modals/SettingsModal";
import { LocationModal } from "@/components/modals/LocationModal";
import { MatchLogsModal } from "@/components/modals/MatchLogsModal";
import { useAuth } from "@/hooks/useAuth";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useChatSocket } from "@/hooks/useChatSocket";
import type { ReportReason } from "@/lib/protocol";
import { getApiUrl } from "@/lib/api";
import { Radio, AlertTriangle, Play } from "lucide-react";

const RADIUS_STORAGE_KEY = "mezship_match_radius_meters";
const DEFAULT_RADIUS_METERS = 5000;

function clampRadiusMeters(meters: number): number {
  if (!Number.isFinite(meters)) return DEFAULT_RADIUS_METERS;
  const km = Math.min(50, Math.max(1, Math.round(meters / 1000)));
  return km * 1000;
}

export function HomeView() {
  const router = useRouter();
  const { user, profile, token, loading: authLoading, updateDisplayName, signOut } = useAuth();
  const {
    lat,
    lng,
    accuracy,
    loading: geoLoading,
    permissionDenied,
    locationName,
    retry: retryGeo,
  } = useGeolocation();

  const [matchingRadius, setMatchingRadius] = useState<number>(DEFAULT_RADIUS_METERS);
  const [isInWorkspace, setIsInWorkspace] = useState(false);
  const [isBanned, setIsBanned] = useState(false);
  const [banReason, setBanReason] = useState<string | null>(null);

  // Modals
  const [showSettings, setShowSettings] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showBlock, setShowBlock] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showMatchLogs, setShowMatchLogs] = useState(false);
  const [pastReportTarget, setPastReportTarget] = useState<{
    matchId: string;
    reportedUserId: string;
    displayName: string;
  } | null>(null);

  const {
    chatState,
    messages,
    partner,
    partnerLeaveReason,
    onlineCount,
    isPartnerTyping,
    isReconnecting,
    isPartnerAway,
    partnerDisconnectSeconds,
    disconnectNotice,
    isSearchTimedOut,
    inactivityWarningSeconds,
    setOnlineCount,
    startMatching,
    sendMessage,
    sendTyping,
    toggleReaction,
    skip,
    leave,
    blockPartner,
    reportPartner,
    reportPastMatch,
  } = useChatSocket(profile?.user_id, profile?.display_name, token, lat, lng);

  // Poll live stats & heartbeat
  useEffect(() => {
    if (authLoading) return;
    let isMounted = true;

    let tabClientId = "default";
    if (typeof window !== "undefined") {
      try {
        const existing = window.sessionStorage.getItem("mezship_client_tab_id");
        if (existing) {
          tabClientId = existing;
        } else {
          tabClientId =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
          window.sessionStorage.setItem("mezship_client_tab_id", tabClientId);
        }
      } catch {}
    }

    async function pollPresenceOrStats() {
      try {
        if (token) {
          const res = await fetch(getApiUrl("/api/presence"), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ clientId: tabClientId }),
          });
          if (res.ok && isMounted) {
            const data = (await res.json()) as { onlineCount?: number };
            if (typeof data.onlineCount === "number" && setOnlineCount) {
              setOnlineCount(Math.max(0, data.onlineCount - 1));
            }
          }
          return;
        }

        const res = await fetch(getApiUrl("/api/stats"));
        if (res.ok && isMounted) {
          const data = (await res.json()) as { onlineCount?: number };
          if (typeof data.onlineCount === "number" && setOnlineCount) {
            setOnlineCount(Math.max(0, data.onlineCount));
          }
        }
      } catch {}
    }

    pollPresenceOrStats();
    const interval = setInterval(pollPresenceOrStats, 10000);

    const handleVisibilityRefresh = () => {
      if (document.visibilityState === "visible") {
        pollPresenceOrStats();
      }
    };

    const handlePresenceUnload = () => {
      if (!token) return;
      try {
        fetch(getApiUrl("/api/presence/leave"), {
          method: "POST",
          keepalive: true,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ clientId: tabClientId }),
        }).catch(() => {});
      } catch {}
    };

    const handlePageHide = (e: PageTransitionEvent) => {
      if (!e.persisted) {
        handlePresenceUnload();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityRefresh);
    window.addEventListener("beforeunload", handlePresenceUnload);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityRefresh);
      window.removeEventListener("beforeunload", handlePresenceUnload);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [token, authLoading, setOnlineCount]);

  // Check ban state
  useEffect(() => {
    if (!token) return;

    async function checkUserStatus() {
      try {
        const banRes = await fetch(getApiUrl("/api/bans/check"), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (banRes.ok) {
          const data = (await banRes.json()) as { isBanned?: boolean; ban?: { reason?: string } };
          if (data.isBanned) {
            setIsBanned(true);
            setBanReason(data.ban?.reason || "Account suspended due to safety report threshold.");
          }
        }
      } catch {
        // Worker API may be offline in frontend-only dev mode
      }
    }

    checkUserStatus();
  }, [token]);

  const radiusKm = Math.round(matchingRadius / 1000);
  const hasCoordinates = lat !== null && lng !== null;

  const handleStartChat = useCallback(() => {
    if (!user) {
      router.push("/auth");
      return;
    }
    if (!hasCoordinates) {
      setShowLocationModal(true);
      retryGeo();
      return;
    }
    setIsInWorkspace(true);
    startMatching(matchingRadius);
  }, [user, router, hasCoordinates, retryGeo, startMatching, matchingRadius]);

  const handleCancelSearch = useCallback(() => {
    // Keep user inside the workspace so left panel shows options & radius adjustment
    setIsInWorkspace(true);
    leave();
  }, [leave]);

  const handleEndChat = useCallback(() => {
    setIsInWorkspace(false);
    leave();
  }, [leave]);

  const handleBackHome = useCallback(() => {
    setIsInWorkspace(false);
    leave();
  }, [leave]);

  const handleRadiusMetersChange = useCallback((meters: number) => {
    const clamped = clampRadiusMeters(meters);
    setMatchingRadius(clamped);
    try {
      window.localStorage.setItem(RADIUS_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleRadiusChange = useCallback(
    (km: number) => {
      handleRadiusMetersChange(km * 1000);
    },
    [handleRadiusMetersChange]
  );

  // Restore saved match radius and sync across tabs
  useEffect(() => {
    const readSavedRadius = () => {
      try {
        const raw = window.localStorage.getItem(RADIUS_STORAGE_KEY);
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            setMatchingRadius(clampRadiusMeters(parsed));
          }
        }
      } catch {
        // Ignore storage access errors
      }
    };

    readSavedRadius();

    const handleStorage = (event: StorageEvent) => {
      if (event.key === RADIUS_STORAGE_KEY || event.key === null) {
        readSavedRadius();
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const isMatched = chatState === "MATCHED";
  const isSearching = chatState === "SEARCHING";
  const showWorkspace = isInWorkspace || isSearching || chatState === "PARTNER_SKIPPED";

  useEffect(() => {
    if (chatState === "MATCHED") {
      setIsInWorkspace(true);
    }
  }, [chatState]);

  // Keyboard Shortcuts (Esc to Start / Skip / Cancel, Enter to Start when idle)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || "").toLowerCase();
      const isInputFocused = activeTag === "input" || activeTag === "textarea";

      if (e.key === "Escape") {
        e.preventDefault();
        if (chatState === "MATCHED") {
          skip();
        } else if (chatState === "SEARCHING") {
          handleCancelSearch();
        } else if (chatState === "IDLE" || chatState === "PARTNER_SKIPPED") {
          handleStartChat();
        }
      } else if (e.key === "Enter" && !isInputFocused) {
        if (chatState === "IDLE" || chatState === "PARTNER_SKIPPED") {
          e.preventDefault();
          handleStartChat();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [chatState, skip, handleCancelSearch, handleStartChat]);

  return (
    <div className="h-full h-dvh max-h-dvh w-full flex flex-col overflow-hidden bg-ink text-paper font-body">
      {/* Header */}
      <Navbar
        profile={profile}
        onlineCount={onlineCount}
        loading={authLoading}
        chatState={chatState}
        onOpenSettings={() => setShowSettings(true)}
        onOpenLocation={() => setShowLocationModal(true)}
        onOpenLogs={() => setShowMatchLogs(true)}
        onSignOut={signOut}
        onHomeClick={handleBackHome}
      />

      {/* Main Viewport (non-scrollable; only chat message stream scrolls) */}
      <main
        className={`flex-1 min-h-0 w-full max-w-6xl mx-auto flex flex-col overflow-hidden ${
          isMatched ? "p-0 lg:px-6 lg:py-6" : "px-4 sm:px-6 py-2.5 sm:py-6"
        }`}
      >
        {/* BAN SCREEN STATE */}
        {isBanned ? (
          <div className="p-6 sm:p-8 rounded-2xl surface-card border-alert/30 text-center max-w-md mx-auto my-auto animate-fade-in">
            <div className="w-12 h-12 rounded-xl bg-alert/10 border border-alert/30 text-alert flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold font-display text-paper mb-2">Signal Blocked</h2>
            <p className="text-xs sm:text-sm text-ash mb-4 leading-relaxed">
              {banReason || "Your account has accumulated reports exceeding safety limits."}
            </p>
            <p className="font-mono text-[11px] text-ash/80">
              Safety blocks are automated based on distinct community reports.
            </p>
          </div>
        ) : isMatched ? (
          /* ACTIVE MATCHED CHAT VIEW */
          <div className="flex-1 min-h-0 w-full flex flex-col lg:grid lg:grid-cols-[310px_1fr] xl:grid-cols-[340px_1fr] gap-3 sm:gap-5 overflow-hidden animate-fade-in">
            {/* Desktop Match Found Sidebar */}
            <MatchSidebar
              partner={partner}
              onSkip={skip}
              onOpenReport={() => setShowReport(true)}
              onOpenBlock={() => setShowBlock(true)}
              isPartnerLeft={Boolean(partnerLeaveReason)}
            />

            {/* Chat Window */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <ChatWindow
                partner={partner}
                messages={messages}
                currentUserId={profile?.user_id}
                currentUserDisplayName={profile?.display_name}
                partnerLeaveReason={partnerLeaveReason}
                isPartnerTyping={isPartnerTyping}
                isReconnecting={isReconnecting}
                isPartnerAway={isPartnerAway}
                partnerDisconnectSeconds={partnerDisconnectSeconds}
                inactivityWarningSeconds={inactivityWarningSeconds}
                onTypingChange={sendTyping}
                onToggleReaction={toggleReaction}
                onSendMessage={sendMessage}
                onSkip={skip}
                onLeave={handleEndChat}
                onOpenReport={() => setShowReport(true)}
                onOpenBlock={() => setShowBlock(true)}
              />
            </div>
          </div>
        ) : showWorkspace ? (
          /* SEARCHING / PAUSED WORKSPACE VIEW */
          <SearchingPanel
            mode={isSearching ? "searching" : "paused"}
            radiusKm={radiusKm}
            onRadiusChange={handleRadiusChange}
            onStartMatching={handleStartChat}
            onCancel={handleCancelSearch}
            onBackHome={handleBackHome}
            isPartnerSkipped={chatState === "PARTNER_SKIPPED"}
            isSearchTimedOut={isSearchTimedOut}
            endReason={partnerLeaveReason}
            disconnectNotice={disconnectNotice}
          />
        ) : (
          /* IDLE / LANDING VIEW */
          <div className="h-full min-h-0 w-full flex flex-col justify-between md:justify-center gap-2 sm:gap-5 md:gap-7 max-w-[380px] md:max-w-5xl mx-auto">
            {permissionDenied && user && (
              <div className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-alert/10 border border-alert/25 text-alert text-[11px] sm:text-xs flex items-center justify-between gap-2 shrink-0 animate-fade-in">
                <span className="truncate">
                  Location permission needed to match nearby.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowLocationModal(true);
                    retryGeo();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-alert text-on-alert font-display font-semibold shrink-0"
                >
                  Enable
                </button>
              </div>
            )}

            {/* Hero Row */}
            <section className="flex flex-col md:grid md:grid-cols-12 md:items-center gap-2 sm:gap-4 md:gap-8 shrink-0">
              {/* Mobile Illustration Above Headline */}
              <div className="md:hidden w-full flex justify-center">
                <HeroIllustration compact />
              </div>

              {/* Left Headline + Subtitle + Desktop CTAs */}
              <div className="md:col-span-7 space-y-1.5 sm:space-y-4">
                <h1 className="font-display text-[26px] sm:text-4xl lg:text-5xl font-bold tracking-tight text-paper leading-[1.1]">
                  Meet someone{" "}
                  <span className="block">
                    nearby,{" "}
                    <span className="text-signal relative inline-block">
                      right now.
                      <svg
                        viewBox="0 0 180 14"
                        fill="none"
                        className="hidden md:block absolute -bottom-1.5 left-0 w-full h-3 text-signal/35 pointer-events-none"
                        aria-hidden="true"
                      >
                        <path
                          d="M3 10C48 3 128 3 177 8"
                          stroke="currentColor"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </span>
                </h1>

                <p className="text-[13px] sm:text-base text-ash leading-snug sm:leading-relaxed max-w-lg">
                  Instant, anonymous conversations with people around you. Random callsigns, no chat history, no logs.
                </p>

                {/* Desktop Hero Buttons */}
                <div className="hidden md:flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleStartChat}
                    className="btn-ptt px-6 py-3 rounded-xl font-display font-semibold text-sm flex items-center gap-2 shadow-sm"
                  >
                    <Radio className="w-4 h-4" />
                    <span>Start Matching</span>
                  </button>

                  <Link
                    href="/how-it-works"
                    className="px-5 py-3 rounded-xl bg-surface hover:bg-surface-raised border border-line text-paper font-display font-semibold text-sm flex items-center gap-2 transition-colors shadow-xs"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>How It Works</span>
                  </Link>
                </div>
              </div>

              {/* Desktop Illustration */}
              <div className="hidden md:flex md:col-span-5 items-center justify-center">
                <HeroIllustration />
              </div>
            </section>

            {/* Feature Cards */}
            <section aria-label="Core guarantees">
              <div className="hidden md:block">
                <TrustBadges variant="desktop" />
              </div>
              <div className="md:hidden">
                <TrustBadges variant="mobile" />
              </div>
            </section>

            {/* Bottom Match Radius Slider Bar */}
            <section aria-label="Match radius controls" className="pb-1">
              <MatchRadiusBar
                radiusKm={radiusKm}
                onRadiusChange={handleRadiusChange}
                onStartMatching={handleStartChat}
                onResetState={handleBackHome}
              />
            </section>
          </div>
        )}
      </main>

      {/* Modals */}
      <LocationModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        lat={lat}
        lng={lng}
        accuracy={accuracy}
        locationName={locationName}
        loading={geoLoading}
        permissionDenied={permissionDenied}
        radiusMeters={matchingRadius}
        onRadiusChange={handleRadiusMetersChange}
        onRetry={retryGeo}
      />

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        currentDisplayName={profile?.display_name || ""}
        onUpdateDisplayName={updateDisplayName}
        token={token}
      />

      <ReportModal
        isOpen={showReport}
        onClose={() => {
          setShowReport(false);
          setPastReportTarget(null);
        }}
        onSubmitReport={async (reason: ReportReason, details?: string) => {
          if (pastReportTarget) {
            return reportPastMatch(
              pastReportTarget.matchId,
              pastReportTarget.reportedUserId,
              reason,
              details
            );
          }
          return reportPartner(reason, details);
        }}
        targetDisplayName={pastReportTarget?.displayName || partner?.displayName}
      />

      <MatchLogsModal
        isOpen={showMatchLogs}
        onClose={() => setShowMatchLogs(false)}
        onOpenReportForPastMatch={(matchId, reportedUserId, displayName) => {
          setPastReportTarget({ matchId, reportedUserId, displayName });
          setShowReport(true);
        }}
        onBlockUser={async (targetUserId) => {
          return blockPartner(targetUserId);
        }}
        token={token}
      />

      <BlockConfirmModal
        isOpen={showBlock}
        onClose={() => setShowBlock(false)}
        onConfirmBlock={blockPartner}
        targetDisplayName={partner?.displayName}
      />
    </div>
  );
}
