"use client";

import { useState, useEffect, type ReactNode } from "react";
import { Navbar } from "@/components/Navbar";
import { SettingsModal } from "@/components/modals/SettingsModal";
import { MatchLogsModal } from "@/components/modals/MatchLogsModal";
import { ReportModal } from "@/components/modals/ReportModal";
import { useAuth } from "@/hooks/useAuth";
import { getApiUrl } from "@/lib/api";
import type { ReportReason } from "@/lib/protocol";
import { markUserReported } from "@/lib/matchLogs";

interface SubpageLayoutProps {
  children: ReactNode;
}

export function SubpageLayout({ children }: SubpageLayoutProps) {
  const { profile, token, loading: authLoading, updateDisplayName, signOut } = useAuth();
  const [onlineCount, setOnlineCount] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showMatchLogs, setShowMatchLogs] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [pastReportTarget, setPastReportTarget] = useState<{
    matchId: string;
    reportedUserId: string;
    displayName: string;
  } | null>(null);

  useEffect(() => {
    if (authLoading) return;
    let isMounted = true;

    async function fetchStats() {
      try {
        const res = await fetch(getApiUrl("/api/stats"));
        if (res.ok && isMounted) {
          const data = (await res.json()) as { onlineCount?: number };
          if (typeof data.onlineCount === "number") {
            const count = token ? Math.max(0, data.onlineCount - 1) : data.onlineCount;
            setOnlineCount(count);
          }
        }
      } catch {}
    }

    fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [token, authLoading]);

  return (
    <div className="h-full h-dvh max-h-dvh w-full flex flex-col overflow-hidden bg-ink text-paper font-body">
      <Navbar
        profile={profile}
        onlineCount={onlineCount}
        loading={authLoading}
        onOpenSettings={() => setShowSettings(true)}
        onOpenLogs={() => setShowMatchLogs(true)}
        onSignOut={signOut}
      />

      <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col">
        <div className="flex-1 min-h-0 w-full max-w-5xl mx-auto px-4 sm:px-6 py-3 sm:py-6 flex flex-col justify-center overflow-hidden">
          {children}
        </div>
      </main>

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        currentDisplayName={profile?.display_name || ""}
        onUpdateDisplayName={updateDisplayName}
        token={token}
      />

      <MatchLogsModal
        isOpen={showMatchLogs}
        onClose={() => setShowMatchLogs(false)}
        onOpenReportForPastMatch={(matchId, reportedUserId, displayName) => {
          setPastReportTarget({ matchId, reportedUserId, displayName });
          setShowReport(true);
        }}
        onBlockUser={async (targetUserId) => {
          if (!token) return false;
          try {
            const res = await fetch(getApiUrl("/api/blocks"), {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ blockedUserId: targetUserId }),
            });
            return res.ok;
          } catch {
            return false;
          }
        }}
        token={token}
      />

      <ReportModal
        isOpen={showReport}
        onClose={() => {
          setShowReport(false);
          setPastReportTarget(null);
        }}
        onSubmitReport={async (reason: ReportReason, details?: string) => {
          if (!token || !pastReportTarget) return false;
          try {
            const res = await fetch(getApiUrl("/api/reports"), {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                matchId: pastReportTarget.matchId,
                reportedUserId: pastReportTarget.reportedUserId,
                reason,
                details,
              }),
            });
            if (res.ok) {
              markUserReported(pastReportTarget.reportedUserId);
            }
            return res.ok;
          } catch {
            return false;
          }
        }}
        targetDisplayName={pastReportTarget?.displayName}
      />
    </div>
  );
}
