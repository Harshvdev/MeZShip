"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { WebSocketServerMessage, ReportReason, MessageReplyInfo } from "@/lib/protocol";
import {
  saveMatchLog,
  updateMatchLogEnd,
  markMatchReported,
  markUserReported,
  getReportedUserIds,
} from "@/lib/matchLogs";
import { getApiUrl } from "@/lib/api";

export type ChatState =
  | "IDLE"
  | "SEARCHING"
  | "MATCHED"
  | "PARTNER_SKIPPED"
  | "ERROR";

export interface ChatMessage {
  id: string;
  senderId: string;
  isSelf: boolean;
  text: string;
  timestamp: number;
  status?: "sending" | "sent" | "failed";
  clientMsgId?: string;
  reactions?: Record<string, string[]>; // emoji -> array of userIds
  replyTo?: MessageReplyInfo;
}

function toggleEmojiInReactions(
  reactions: Record<string, string[]> | undefined,
  emoji: string,
  userId: string
): Record<string, string[]> {
  const current = { ...(reactions || {}) };
  const userList = current[emoji] ? [...current[emoji]] : [];
  const idx = userList.indexOf(userId);
  if (idx !== -1) {
    userList.splice(idx, 1);
  } else {
    userList.push(userId);
  }

  if (userList.length === 0) {
    delete current[emoji];
  } else {
    current[emoji] = userList;
  }
  return current;
}

// Automatically end matchmaking search after 2 minutes without a match
const SEARCH_TIMEOUT_MS = 120_000;
const SEARCH_TIMEOUT_MESSAGE =
  "No nearby match found within 2 minutes. Try widening your radius or searching again.";

const ACTIVE_MATCH_STORAGE_KEY = "mezship_active_match";
const ACTIVE_MATCH_CACHE_TTL_MS = 14_000;

export interface PartnerInfo {
  userId: string;
  displayName: string;
  distanceMeters: number;
  hasPreciseDistance?: boolean;
  campusId?: string;
}

interface SavedActiveMatch {
  matchId: string;
  userId: string;
  partner: PartnerInfo;
  savedAt: number;
}

function saveActiveMatchCache(matchId: string, userId: string, partner: PartnerInfo | null) {
  if (typeof window === "undefined" || !matchId || !userId || !partner) return;
  try {
    const payload: SavedActiveMatch = {
      matchId,
      userId,
      partner,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(payload));
  } catch {}
}

function readActiveMatchCache(userId: string): SavedActiveMatch | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_MATCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedActiveMatch>;
    if (
      !parsed ||
      typeof parsed.matchId !== "string" ||
      parsed.userId !== userId ||
      !parsed.partner ||
      typeof parsed.savedAt !== "number"
    ) {
      window.localStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > ACTIVE_MATCH_CACHE_TTL_MS) {
      window.localStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
      return null;
    }
    return parsed as SavedActiveMatch;
  } catch {
    return null;
  }
}

function clearActiveMatchCache() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
  } catch {}
}

export function useChatSocket(
  userId: string | undefined,
  displayName: string | undefined,
  token: string | null,
  userLat: number | null,
  userLng: number | null
) {
  const [chatState, setChatState] = useState<ChatState>("IDLE");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [partner, setPartner] = useState<PartnerInfo | null>(null);
  const [currentMatchId, setCurrentMatchId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [partnerLeaveReason, setPartnerLeaveReason] = useState<
    "skip" | "leave" | "disconnect" | "inactivity" | null
  >(null);
  const [queueCount, setQueueCount] = useState<number>(0);
  const [onlineCount, setOnlineCount] = useState<number>(0);
  const [isPartnerTyping, setIsPartnerTyping] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [isPartnerAway, setIsPartnerAway] = useState<boolean>(false);
  const [isSearchTimedOut, setIsSearchTimedOut] = useState<boolean>(false);
  const [inactivityWarningSeconds, setInactivityWarningSeconds] = useState<number | null>(null);
  const [partnerDisconnectSeconds, setPartnerDisconnectSeconds] = useState<number | null>(null);
  const [disconnectNotice, setDisconnectNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const currentRadiusRef = useRef<number>(5000);
  const userIdRef = useRef<string | undefined>(userId);
  const userLatRef = useRef<number | null>(userLat);
  const userLngRef = useRef<number | null>(userLng);
  const partnerRef = useRef<PartnerInfo | null>(partner);
  const activeMatchIdRef = useRef<string | null>(null);
  const chatStateRef = useRef<ChatState>(chatState);
  const partnerLeaveReasonRef = useRef<
    "skip" | "leave" | "disconnect" | "inactivity" | null
  >(partnerLeaveReason);
  const hasEnteredMatchedChatRef = useRef<boolean>(false);
  const sentUnloadBeaconRef = useRef<number>(0);
  const autoReconnectTimerRef = useRef<any>(null);
  const roomResumeTimerRef = useRef<any>(null);
  const searchStartedAtRef = useRef<number | null>(null);
  const searchTimeoutTimerRef = useRef<any>(null);
  const roomReconnectAttemptsRef = useRef<number>(0);
  const handshakeRejectCountRef = useRef<number>(0);
  const isManualReconnectingRef = useRef<boolean>(false);
  const pingIntervalRef = useRef<any>(null);
  const watchdogIntervalRef = useRef<any>(null);
  const lastHeartbeatResponseRef = useRef<number>(Date.now());
  const partnerTypingTimeoutRef = useRef<any>(null);
  const clientTypingTimeoutRef = useRef<any>(null);
  const isClientTypingRef = useRef<boolean>(false);
  const lastTypingSentRef = useRef<number>(0);
  const pendingAcksRef = useRef<Map<string, any>>(new Map());
  const outboundQueueRef = useRef<Array<{ clientMsgId: string; text: string; replyTo?: MessageReplyInfo }>>([]);
  const outboundReactionsRef = useRef<Array<{ messageId: string; emoji: string }>>([]);
  const clientIdRef = useRef<string>("");
  const startMatchingRef = useRef<(radius?: number, isResumeQueue?: boolean) => void>(() => {});

  if (!clientIdRef.current && typeof window !== "undefined") {
    try {
      const existingTabId = window.sessionStorage.getItem("mezship_client_tab_id");
      if (existingTabId) {
        clientIdRef.current = existingTabId;
      } else {
        const nextId =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        window.sessionStorage.setItem("mezship_client_tab_id", nextId);
        clientIdRef.current = nextId;
      }
    } catch {
      clientIdRef.current = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    }
  }

  userIdRef.current = userId;
  partnerRef.current = partner;
  chatStateRef.current = chatState;
  partnerLeaveReasonRef.current = partnerLeaveReason;

  // Exclusion refs: session-scoped reports and persistent blocks
  const sessionReportedUsersRef = useRef<Set<string>>(new Set());
  const blockedUserIdsRef = useRef<Set<string>>(new Set());

  // Fetch blocked users when token is available
  useEffect(() => {
    if (token) {
      fetch(getApiUrl("/api/blocks"), {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ blocks?: Array<{ blocked_user_id: string }> }>) : null))
        .then((data) => {
          if (data?.blocks && Array.isArray(data.blocks)) {
            for (const b of data.blocks) {
              if (b.blocked_user_id) {
                blockedUserIdsRef.current.add(b.blocked_user_id);
              }
            }
          }
        })
        .catch(() => {});
    }
  }, [token]);

  // Keep refs synced and broadcast location updates while waiting in queue
  useEffect(() => {
    userLatRef.current = userLat;
    userLngRef.current = userLng;

    if (
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN &&
      chatState === "SEARCHING" &&
      userLat !== null &&
      userLng !== null
    ) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: "update_location",
            lat: userLat,
            lng: userLng,
            radius: currentRadiusRef.current,
          })
        );
      } catch (err) {
        console.error("Failed to send update_location:", err);
      }
    }
  }, [userLat, userLng, chatState]);

  const getWsBaseUrl = (path: string) => {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;

    // 1. Fallback based on client window location for local dev
    if (typeof window !== "undefined") {
      const hostname = window.location.hostname;
      const isLocal =
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.startsWith("192.168.") ||
        hostname.startsWith("10.") ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname);

      if (isLocal) {
        if (
          process.env.NEXT_PUBLIC_WS_URL &&
          (process.env.NEXT_PUBLIC_WS_URL.includes("localhost") ||
            process.env.NEXT_PUBLIC_WS_URL.includes("127.0.0.1"))
        ) {
          const base = process.env.NEXT_PUBLIC_WS_URL.trim()
            .replace(/['"]+/g, "")
            .replace(/localhost/g, "127.0.0.1")
            .replace(/\/+$/, "");
          return `${base}${cleanPath}`;
        }
        if (
          process.env.NEXT_PUBLIC_WORKER_URL &&
          (process.env.NEXT_PUBLIC_WORKER_URL.includes("localhost") ||
            process.env.NEXT_PUBLIC_WORKER_URL.includes("127.0.0.1"))
        ) {
          const base = process.env.NEXT_PUBLIC_WORKER_URL.trim()
            .replace(/['"]+/g, "")
            .replace(/localhost/g, "127.0.0.1")
            .replace(/^https:\/\//i, "wss://")
            .replace(/^http:\/\//i, "ws://")
            .replace(/\/+$/, "");
          return `${base}${cleanPath}`;
        }
        const resolvedHost = hostname === "localhost" ? "127.0.0.1" : hostname;
        return `ws://${resolvedHost}:8787${cleanPath}`;
      }
    }

    // 2. Explicit WebSocket URL (Production wss:// or configured ws://)
    if (process.env.NEXT_PUBLIC_WS_URL) {
      const base = process.env.NEXT_PUBLIC_WS_URL.trim()
        .replace(/['"]+/g, "")
        .replace(/localhost/g, "127.0.0.1")
        .replace(/\/+$/, "");
      return `${base}${cleanPath}`;
    }

    // 3. Derive WebSocket URL from configured Worker URL
    if (process.env.NEXT_PUBLIC_WORKER_URL) {
      const base = process.env.NEXT_PUBLIC_WORKER_URL.trim()
        .replace(/['"]+/g, "")
        .replace(/localhost/g, "127.0.0.1")
        .replace(/^https:\/\//i, "wss://")
        .replace(/^http:\/\//i, "ws://")
        .replace(/\/+$/, "");
      return `${base}${cleanPath}`;
    }

    return `ws://127.0.0.1:8787${cleanPath}`;
  };

  const closeCurrentSocket = useCallback(() => {
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (watchdogIntervalRef.current) {
      clearInterval(watchdogIntervalRef.current);
      watchdogIntervalRef.current = null;
    }
    if (autoReconnectTimerRef.current) {
      clearTimeout(autoReconnectTimerRef.current);
      autoReconnectTimerRef.current = null;
    }
    if (roomResumeTimerRef.current) {
      clearTimeout(roomResumeTimerRef.current);
      roomResumeTimerRef.current = null;
    }
    if (searchTimeoutTimerRef.current) {
      clearTimeout(searchTimeoutTimerRef.current);
      searchTimeoutTimerRef.current = null;
    }
    if (partnerTypingTimeoutRef.current) {
      clearTimeout(partnerTypingTimeoutRef.current);
      partnerTypingTimeoutRef.current = null;
    }
    if (clientTypingTimeoutRef.current) {
      clearTimeout(clientTypingTimeoutRef.current);
      clientTypingTimeoutRef.current = null;
    }
    isClientTypingRef.current = false;
    lastTypingSentRef.current = 0;
    setIsPartnerTyping(false);

    pendingAcksRef.current.forEach((timer) => clearTimeout(timer));
    pendingAcksRef.current.clear();

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
  }, []);

  const handleSearchTimeout = useCallback(
    (msg = SEARCH_TIMEOUT_MESSAGE) => {
      if (searchTimeoutTimerRef.current) {
        clearTimeout(searchTimeoutTimerRef.current);
        searchTimeoutTimerRef.current = null;
      }
      searchStartedAtRef.current = null;
      isManualReconnectingRef.current = true;
      closeCurrentSocket();
      isManualReconnectingRef.current = false;
      setIsSearchTimedOut(true);
      setDisconnectNotice(null);
      setChatState("IDLE");
      setStatusMessage(msg);
    },
    [closeCurrentSocket]
  );

  const startHeartbeat = useCallback((ws: WebSocket) => {
    lastHeartbeatResponseRef.current = Date.now();

    if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
    pingIntervalRef.current = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN && document.visibilityState !== "hidden") {
        try {
          ws.send(JSON.stringify({ type: "ping" }));
          if (
            chatStateRef.current === "MATCHED" &&
            activeMatchIdRef.current &&
            userIdRef.current &&
            partnerRef.current &&
            !partnerLeaveReasonRef.current
          ) {
            saveActiveMatchCache(activeMatchIdRef.current, userIdRef.current, partnerRef.current);
          }
        } catch (e) {
          console.warn("Ping send error:", e);
        }
      }
    }, 4000);

    if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
    watchdogIntervalRef.current = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        // Mobile browsers freeze/throttle JS timers in Recents/background; do not kill the socket while hidden
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          lastHeartbeatResponseRef.current = Date.now();
          return;
        }
        if (Date.now() - lastHeartbeatResponseRef.current > 10000) {
          console.warn("WebSocket watchdog timeout: no traffic in 10s. Reconnecting...");
          try {
            ws.close();
          } catch {}
        }
      }
    }, 2000);
  }, []);

  const sendTyping = useCallback(
    (typing: boolean) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        return;
      }

      if (typing) {
        setInactivityWarningSeconds(null);
        const now = Date.now();
        // Send typing_start immediately or if last pulse was > 1800ms ago
        if (!isClientTypingRef.current || now - lastTypingSentRef.current > 1800) {
          isClientTypingRef.current = true;
          lastTypingSentRef.current = now;
          try {
            wsRef.current.send(JSON.stringify({ type: "typing_start" }));
          } catch {}
        }

        if (clientTypingTimeoutRef.current) clearTimeout(clientTypingTimeoutRef.current);
        clientTypingTimeoutRef.current = setTimeout(() => {
          if (isClientTypingRef.current && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            isClientTypingRef.current = false;
            try {
              wsRef.current.send(JSON.stringify({ type: "typing_stop" }));
            } catch {}
          }
        }, 1500);
      } else {
        if (clientTypingTimeoutRef.current) {
          clearTimeout(clientTypingTimeoutRef.current);
          clientTypingTimeoutRef.current = null;
        }
        if (isClientTypingRef.current) {
          isClientTypingRef.current = false;
          try {
            wsRef.current.send(JSON.stringify({ type: "typing_stop" }));
          } catch {}
        }
      }
    },
    []
  );

  const connectToRoom = useCallback(
    (matchId: string, isResume = false) => {
      isManualReconnectingRef.current = true;
      closeCurrentSocket();
      isManualReconnectingRef.current = false;

      if (!isResume) {
        setPartnerLeaveReason(null);
        roomReconnectAttemptsRef.current = 0;
        handshakeRejectCountRef.current = 0;
        hasEnteredMatchedChatRef.current = false;
        setIsReconnecting(false);
        setIsPartnerAway(false);
        setPartnerDisconnectSeconds(null);
        setInactivityWarningSeconds(null);
        setIsSearchTimedOut(false);
        outboundReactionsRef.current = [];
      } else {
        setIsReconnecting(true);
      }
      activeMatchIdRef.current = matchId;

      const clientParam = clientIdRef.current ? `&clientId=${encodeURIComponent(clientIdRef.current)}` : "";
      const wsUrl = `${getWsBaseUrl(`/ws/room/${matchId}`)}?userId=${encodeURIComponent(
        userId || ""
      )}&displayName=${encodeURIComponent(displayName || "")}&matchId=${matchId}&token=${encodeURIComponent(
        token || ""
      )}${clientParam}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      let didOpen = false;
      let handledTerminalClose = false;

      const markSessionEnded = (reason: "skip" | "leave" | "disconnect" | "inactivity", msg: string) => {
        if (handledTerminalClose) return;
        handledTerminalClose = true;
        clearActiveMatchCache();
        outboundQueueRef.current = [];
        outboundReactionsRef.current = [];
        setIsReconnecting(false);
        setIsPartnerAway(false);
        setPartnerDisconnectSeconds(null);
        setInactivityWarningSeconds(null);
        setPartnerLeaveReason(reason);
        setChatState("PARTNER_SKIPPED");
        setStatusMessage(msg);
        if (activeMatchIdRef.current) {
          updateMatchLogEnd(activeMatchIdRef.current, reason);
        }
      };

      const scheduleRoomReconnect = () => {
        if (
          handledTerminalClose ||
          isManualReconnectingRef.current ||
          partnerLeaveReasonRef.current ||
          activeMatchIdRef.current !== matchId
        ) {
          return;
        }
        if (chatStateRef.current !== "MATCHED" && !isResume && chatStateRef.current !== "SEARCHING") {
          return;
        }

        setIsReconnecting(true);

        // Wait passively while backgrounded; visibilitychange/focus/pageshow resumes immediately
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        if (roomResumeTimerRef.current) return;

        if (roomReconnectAttemptsRef.current >= 15) {
          markSessionEnded("disconnect", "Connection lost. Please try matching again.");
          return;
        }

        roomReconnectAttemptsRef.current += 1;
        const delay = Math.min(5000, Math.round(700 * Math.pow(1.35, roomReconnectAttemptsRef.current - 1)));
        setStatusMessage("Reconnecting to chat...");
        roomResumeTimerRef.current = setTimeout(() => {
          roomResumeTimerRef.current = null;
          if (
            activeMatchIdRef.current === matchId &&
            !partnerLeaveReasonRef.current &&
            (chatStateRef.current === "MATCHED" || chatStateRef.current === "SEARCHING")
          ) {
            connectToRoom(matchId, true);
          }
        }, delay);
      };

      const connectionWatchdog = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          if (isResume || chatStateRef.current === "MATCHED" || activeMatchIdRef.current === matchId) {
            console.warn("Room connection timed out. Retrying room connection...");
            isManualReconnectingRef.current = true;
            closeCurrentSocket();
            isManualReconnectingRef.current = false;
            scheduleRoomReconnect();
          } else {
            console.warn("Room connection timed out. Reconnecting to queue...");
            closeCurrentSocket();
            startMatchingRef.current(currentRadiusRef.current, true);
          }
        }
      }, 4500);

      ws.onopen = () => {
        didOpen = true;
        clearTimeout(connectionWatchdog);
        roomReconnectAttemptsRef.current = 0;
        handshakeRejectCountRef.current = 0;
        if (roomResumeTimerRef.current) {
          clearTimeout(roomResumeTimerRef.current);
          roomResumeTimerRef.current = null;
        }
        startHeartbeat(ws);
      };

      ws.onmessage = (event) => {
        try {
          lastHeartbeatResponseRef.current = Date.now();
          const data: WebSocketServerMessage = JSON.parse(event.data);

          if (data.type === "pong") return;

          if (data.type === "chat_ready") {
            hasEnteredMatchedChatRef.current = true;
            setChatState("MATCHED");
            setIsReconnecting(false);
            setPartnerDisconnectSeconds(null);
            setDisconnectNotice(null);
            setStatusMessage("Connected! Start chatting.");
            setIsPartnerTyping(false);
            if (userIdRef.current && partnerRef.current) {
              saveActiveMatchCache(matchId, userIdRef.current, partnerRef.current);
            }

            // Flush any messages the user sent while the socket was reconnecting
            if (outboundQueueRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
              const queued = [...outboundQueueRef.current];
              outboundQueueRef.current = [];
              for (const item of queued) {
                const prevTimer = pendingAcksRef.current.get(item.clientMsgId);
                if (prevTimer) clearTimeout(prevTimer);
                const ackTimer = setTimeout(() => {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.clientMsgId === item.clientMsgId && m.status === "sending"
                        ? wsRef.current && wsRef.current.readyState === WebSocket.OPEN
                          ? { ...m, status: "sent" }
                          : { ...m, status: "failed" }
                        : m
                    )
                  );
                  pendingAcksRef.current.delete(item.clientMsgId);
                }, 1500);
                pendingAcksRef.current.set(item.clientMsgId, ackTimer);

                try {
                  ws.send(
                    JSON.stringify({
                      type: "message",
                      text: item.text,
                      clientMsgId: item.clientMsgId,
                      replyTo: item.replyTo,
                    })
                  );
                } catch {
                  clearTimeout(ackTimer);
                  pendingAcksRef.current.delete(item.clientMsgId);
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.clientMsgId === item.clientMsgId ? { ...m, status: "failed" } : m
                    )
                  );
                }
              }
            }

            // Flush any reactions toggled while the socket was reconnecting
            if (outboundReactionsRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
              const queuedReactions = [...outboundReactionsRef.current];
              outboundReactionsRef.current = [];
              for (const item of queuedReactions) {
                try {
                  ws.send(
                    JSON.stringify({
                      type: "reaction",
                      messageId: item.messageId,
                      emoji: item.emoji,
                    })
                  );
                } catch {
                  // Ignore send error on reconnect flush
                }
              }
            }
          } else if (data.type === "room_history") {
            const incoming = data.messages || [];
            if (incoming.length > 0) {
              setMessages((prev) => {
                const next = [...prev];
                for (const h of incoming) {
                  const existingIdx = next.findIndex(
                    (m) =>
                      m.id === h.id ||
                      (h.clientMsgId &&
                        (m.clientMsgId === h.clientMsgId || m.id === h.clientMsgId))
                  );
                  if (existingIdx !== -1) {
                    const existing = next[existingIdx];
                    if (existing.clientMsgId) {
                      const timer = pendingAcksRef.current.get(existing.clientMsgId);
                      if (timer) {
                        clearTimeout(timer);
                        pendingAcksRef.current.delete(existing.clientMsgId);
                      }
                    }
                    next[existingIdx] = {
                      ...existing,
                      id: h.id,
                      clientMsgId: h.clientMsgId || existing.clientMsgId,
                      timestamp: h.timestamp,
                      status: "sent",
                      replyTo: h.replyTo || existing.replyTo,
                      reactions: h.reactions || existing.reactions,
                    };
                  } else {
                    next.push({
                      id: h.id,
                      clientMsgId: h.clientMsgId,
                      senderId: h.senderId,
                      isSelf: h.senderId === userId,
                      text: h.text,
                      timestamp: h.timestamp,
                      status: "sent",
                      replyTo: h.replyTo,
                      reactions: h.reactions,
                    });
                  }
                }
                next.sort((a, b) => a.timestamp - b.timestamp);
                return next;
              });
            }
          } else if (data.type === "partner_connected") {
            setIsReconnecting(false);
            setIsPartnerAway(false);
            setPartnerDisconnectSeconds(null);
            setStatusMessage("Partner connected. Say hi!");
          } else if (data.type === "partner_status") {
            if (data.status === "reconnecting") {
              setIsPartnerAway(false);
              setPartnerDisconnectSeconds(
                typeof data.disconnectSeconds === "number" ? data.disconnectSeconds : 12
              );
            } else if (data.status === "away") {
              setIsPartnerAway(true);
              setPartnerDisconnectSeconds(null);
            } else {
              setIsPartnerAway(false);
              setPartnerDisconnectSeconds(null);
              setIsReconnecting(false);
            }
          } else if (data.type === "inactivity_warning") {
            setInactivityWarningSeconds(data.remainingSeconds);
          } else if (data.type === "message") {
            setInactivityWarningSeconds(null);
            if (data.senderId !== userId) {
              setIsPartnerAway(false);
              setPartnerDisconnectSeconds(null);
            }
            setIsPartnerTyping(false);
            if (partnerTypingTimeoutRef.current) {
              clearTimeout(partnerTypingTimeoutRef.current);
              partnerTypingTimeoutRef.current = null;
            }
            setMessages((prev) => {
              // If this message was echoed back from our own send, reconcile optimistic message
              const pendingIdx = prev.findIndex(
                (m) =>
                  (data.clientMsgId && m.clientMsgId === data.clientMsgId) ||
                  (m.isSelf && m.status === "sending" && m.text === data.text)
              );
              if (pendingIdx !== -1 && data.senderId === userId) {
                const updated = [...prev];
                const pending = updated[pendingIdx];
                if (pending.clientMsgId) {
                  const timer = pendingAcksRef.current.get(pending.clientMsgId);
                  if (timer) {
                    clearTimeout(timer);
                    pendingAcksRef.current.delete(pending.clientMsgId);
                  }
                }
                updated[pendingIdx] = {
                  ...pending,
                  id: data.id,
                  timestamp: data.timestamp,
                  status: "sent",
                  replyTo: data.replyTo || pending.replyTo,
                };
                return updated;
              }

              // Deduplicate by id or clientMsgId if already in array
              if (
                prev.some(
                  (m) => m.id === data.id || (data.clientMsgId && m.clientMsgId === data.clientMsgId)
                )
              ) {
                return prev;
              }

              const newMsg: ChatMessage = {
                id: data.id,
                clientMsgId: data.clientMsgId,
                senderId: data.senderId,
                isSelf: data.senderId === userId,
                text: data.text,
                timestamp: data.timestamp,
                status: "sent",
                replyTo: data.replyTo,
              };
              return [...prev, newMsg];
            });
          } else if (data.type === "message_ack") {
            const { clientMsgId, id, timestamp } = data;
            const timer = pendingAcksRef.current.get(clientMsgId);
            if (timer) {
              clearTimeout(timer);
              pendingAcksRef.current.delete(clientMsgId);
            }
            setMessages((prev) =>
              prev.map((msg) =>
                msg.clientMsgId === clientMsgId || msg.id === clientMsgId
                  ? { ...msg, id, timestamp, status: "sent" }
                  : msg
              )
            );
          } else if (data.type === "reaction") {
            setInactivityWarningSeconds(null);
            const { messageId, emoji, senderId } = data;
            if (senderId !== userId) {
              setPartnerDisconnectSeconds(null);
            }
            setMessages((prev) =>
              prev.map((msg) => {
                if (msg.id === messageId || msg.clientMsgId === messageId) {
                  const nextReactions = toggleEmojiInReactions(msg.reactions, emoji, senderId);
                  return { ...msg, reactions: nextReactions };
                }
                return msg;
              })
            );
          } else if (data.type === "typing_start") {
            if (data.senderId === userId) return;
            setInactivityWarningSeconds(null);
            setIsPartnerAway(false);
            setPartnerDisconnectSeconds(null);
            setIsPartnerTyping(true);
            if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
            partnerTypingTimeoutRef.current = setTimeout(() => {
              setIsPartnerTyping(false);
            }, 3000);
          } else if (data.type === "typing_stop") {
            if (data.senderId === userId) return;
            setIsPartnerTyping(false);
            if (partnerTypingTimeoutRef.current) {
              clearTimeout(partnerTypingTimeoutRef.current);
              partnerTypingTimeoutRef.current = null;
            }
          } else if (data.type === "partner_skipped") {
            setIsPartnerTyping(false);
            if (partnerTypingTimeoutRef.current) {
              clearTimeout(partnerTypingTimeoutRef.current);
              partnerTypingTimeoutRef.current = null;
            }
            if (roomResumeTimerRef.current) {
              clearTimeout(roomResumeTimerRef.current);
              roomResumeTimerRef.current = null;
            }
            const wasLiveInRoom = didOpen || hasEnteredMatchedChatRef.current;
            const reason = data.reason || "skip";
            const msg =
              reason === "leave"
                ? "Partner left the chat."
                : reason === "disconnect"
                ? "Partner disconnected."
                : reason === "inactivity"
                ? "Chat ended after 3 minutes of inactivity."
                : "Partner skipped. Searching for next match...";
            markSessionEnded(reason, msg);

            if (wasLiveInRoom && reason === "disconnect") {
              setDisconnectNotice("Partner disconnected · Searching for someone new...");
              startMatchingRef.current(currentRadiusRef.current, false);
            } else if (wasLiveInRoom && reason === "skip") {
              if (autoReconnectTimerRef.current) clearTimeout(autoReconnectTimerRef.current);
              autoReconnectTimerRef.current = setTimeout(() => {
                autoReconnectTimerRef.current = null;
                startMatchingRef.current(currentRadiusRef.current, false);
              }, 600);
            }
          }
        } catch (e) {
          console.error("Room WS Parse error:", e);
        }
      };

      ws.onclose = () => {
        clearTimeout(connectionWatchdog);
        setIsPartnerTyping(false);

        // Keep queued messages in "sending" state; only fail messages that were not queued for resume
        const queuedIds = new Set(outboundQueueRef.current.map((q) => q.clientMsgId));
        setMessages((prev) =>
          prev.map((m) =>
            m.status === "sending" && !(m.clientMsgId && queuedIds.has(m.clientMsgId))
              ? { ...m, status: "failed" }
              : m
          )
        );
        pendingAcksRef.current.forEach((t, id) => {
          if (!queuedIds.has(id)) {
            clearTimeout(t);
            pendingAcksRef.current.delete(id);
          }
        });

        if (handledTerminalClose || isManualReconnectingRef.current || partnerLeaveReasonRef.current) {
          return;
        }

        // If handshake was rejected before opening (e.g. HTTP 410 from ended room), verify server reachability
        if (!didOpen && activeMatchIdRef.current === matchId) {
          handshakeRejectCountRef.current += 1;
          if (handshakeRejectCountRef.current >= 2) {
            fetch(getApiUrl("/api/stats"))
              .then((res) => {
                if (res.ok && activeMatchIdRef.current === matchId && !partnerLeaveReasonRef.current) {
                  markSessionEnded("disconnect", "Session ended while disconnected.");
                } else {
                  scheduleRoomReconnect();
                }
              })
              .catch(() => {
                scheduleRoomReconnect();
              });
            return;
          }
        }

        if (
          activeMatchIdRef.current === matchId &&
          (chatStateRef.current === "MATCHED" || chatStateRef.current === "SEARCHING")
        ) {
          scheduleRoomReconnect();
        }
      };

      ws.onerror = () => {
        clearTimeout(connectionWatchdog);
        if (handledTerminalClose || isManualReconnectingRef.current || partnerLeaveReasonRef.current) {
          return;
        }
        // Let onclose drive reconnect/fallback so handshake checks don't double-fire
        if (
          activeMatchIdRef.current === matchId &&
          (chatStateRef.current === "MATCHED" || chatStateRef.current === "SEARCHING")
        ) {
          setIsReconnecting(true);
        }
      };
    },
    [userId, displayName, token, closeCurrentSocket, startHeartbeat]
  );

  const startMatching = useCallback(
    (radius = 5000, isResumeQueue = false) => {
      if (!userId || !token) {
        setStatusMessage("Authenticating session...");
        return;
      }
      const latToSend = userLatRef.current ?? userLat;
      const lngToSend = userLngRef.current ?? userLng;

      const isValidCoords =
        typeof latToSend === "number" &&
        typeof lngToSend === "number" &&
        Number.isFinite(latToSend) &&
        Number.isFinite(lngToSend) &&
        latToSend >= -90 &&
        latToSend <= 90 &&
        lngToSend >= -180 &&
        lngToSend <= 180 &&
        (latToSend !== 0 || lngToSend !== 0);

      if (!isValidCoords) {
        setStatusMessage("Location permission or fix is required to start matching.");
        setChatState("IDLE");
        return;
      }

      if (!isResumeQueue || !searchStartedAtRef.current) {
        searchStartedAtRef.current = Date.now();
        setIsSearchTimedOut(false);
      }

      const remainingSearchMs = SEARCH_TIMEOUT_MS - (Date.now() - searchStartedAtRef.current);
      if (remainingSearchMs <= 0) {
        handleSearchTimeout();
        return;
      }

      if (autoReconnectTimerRef.current) {
        clearTimeout(autoReconnectTimerRef.current);
        autoReconnectTimerRef.current = null;
      }

      isManualReconnectingRef.current = true;
      closeCurrentSocket();
      isManualReconnectingRef.current = false;

      searchTimeoutTimerRef.current = setTimeout(() => {
        if (chatStateRef.current === "SEARCHING") {
          handleSearchTimeout();
        }
      }, remainingSearchMs);

      currentRadiusRef.current = radius;
      outboundQueueRef.current = [];
      outboundReactionsRef.current = [];
      activeMatchIdRef.current = null;
      hasEnteredMatchedChatRef.current = false;
      clearActiveMatchCache();
      setIsReconnecting(false);
      setIsPartnerAway(false);
      setPartnerDisconnectSeconds(null);
      setInactivityWarningSeconds(null);
      setMessages([]);
      setPartner(null);
      setCurrentMatchId(null);
      setPartnerLeaveReason(null);
      setIsPartnerTyping(false);
      setChatState("SEARCHING");
      const radiusKm = (radius / 1000).toFixed(0);
      setStatusMessage(`Searching for nearby users within ${radiusKm} km...`);

      const excludeIds = Array.from(sessionReportedUsersRef.current).filter(Boolean);
      const excludeParam = excludeIds.length > 0 ? `&excludeUserIds=${encodeURIComponent(excludeIds.join(","))}` : "";
      const resumeParam = isResumeQueue ? "&resumeQueue=1" : "";
      const clientParam = clientIdRef.current ? `&clientId=${encodeURIComponent(clientIdRef.current)}` : "";

      const wsUrl = `${getWsBaseUrl("/ws/queue")}?userId=${encodeURIComponent(
        userId
      )}&displayName=${encodeURIComponent(
        displayName || "Anonymous"
      )}&lat=${latToSend}&lng=${lngToSend}&radius=${radius}&token=${encodeURIComponent(token || "")}${excludeParam}${resumeParam}${clientParam}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const queueHandshakeWatchdog = setTimeout(() => {
        if (
          ws === wsRef.current &&
          ws.readyState !== WebSocket.OPEN &&
          chatStateRef.current === "SEARCHING" &&
          typeof document !== "undefined" &&
          document.visibilityState !== "hidden"
        ) {
          console.warn("Queue WebSocket handshake timed out. Retrying...");
          startMatchingRef.current(currentRadiusRef.current, true);
        }
      }, 4500);

      ws.onopen = () => {
        clearTimeout(queueHandshakeWatchdog);
        startHeartbeat(ws);
      };

      ws.onmessage = (event) => {
        try {
          lastHeartbeatResponseRef.current = Date.now();
          const data: WebSocketServerMessage = JSON.parse(event.data);

          if (data.type === "pong") return;

          if (data.type === "match_found") {
            if (searchTimeoutTimerRef.current) {
              clearTimeout(searchTimeoutTimerRef.current);
              searchTimeoutTimerRef.current = null;
            }
            searchStartedAtRef.current = null;
            setIsSearchTimedOut(false);
            const partnerId = data.partner?.userId;

            // Clear any lingering reconnect timer
            if (autoReconnectTimerRef.current) {
              clearTimeout(autoReconnectTimerRef.current);
              autoReconnectTimerRef.current = null;
            }

            // Defense-in-depth: client-side guard against matching excluded users
            if (
              partnerId &&
              (sessionReportedUsersRef.current.has(partnerId) ||
                blockedUserIdsRef.current.has(partnerId))
            ) {
              console.warn(
                `Ignoring match_found for excluded user ${partnerId}. Re-queuing...`
              );
              closeCurrentSocket();
              startMatching(currentRadiusRef.current);
              return;
            }

            setCurrentMatchId(data.matchId);
            activeMatchIdRef.current = data.matchId;

            saveMatchLog({
              matchId: data.matchId,
              partnerUserId: data.partner.userId,
              partnerDisplayName: data.partner.displayName,
              distanceMeters: data.distanceMeters,
              hasPreciseDistance: data.hasPreciseDistance,
              campusId: data.campusId || "nearby",
              matchedAt: Date.now(),
            });

            setPartner({
              userId: data.partner.userId,
              displayName: data.partner.displayName,
              distanceMeters: data.distanceMeters,
              hasPreciseDistance: data.hasPreciseDistance,
              campusId: data.campusId,
            });
            connectToRoom(data.matchId);
          } else if (data.type === "queue_joined") {
            setStatusMessage(data.message);
            if (typeof data.queueCount === "number") {
              setQueueCount(data.queueCount);
            }
            if (typeof data.onlineCount === "number") {
              setOnlineCount(data.onlineCount);
            }
          } else if (data.type === "search_timeout") {
            handleSearchTimeout(data.message);
          }
        } catch (e) {
          console.error("Queue WS Parse error:", e);
        }
      };

      ws.onclose = (event) => {
        clearTimeout(queueHandshakeWatchdog);
        if (isManualReconnectingRef.current) {
          return;
        }
        if (event.code === 4001) {
          if (searchTimeoutTimerRef.current) {
            clearTimeout(searchTimeoutTimerRef.current);
            searchTimeoutTimerRef.current = null;
          }
          searchStartedAtRef.current = null;
          setChatState("IDLE");
          setStatusMessage("Search started on another tab or device.");
          return;
        }
        if (chatStateRef.current === "SEARCHING") {
          setStatusMessage("Matchmaking connection dropped. Reconnecting...");
          if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            return;
          }
          if (autoReconnectTimerRef.current) clearTimeout(autoReconnectTimerRef.current);
          autoReconnectTimerRef.current = setTimeout(() => {
            autoReconnectTimerRef.current = null;
            if (chatStateRef.current === "SEARCHING") {
              startMatchingRef.current(currentRadiusRef.current, true);
            }
          }, 1000);
        }
      };

      ws.onerror = () => {
        clearTimeout(queueHandshakeWatchdog);
        if (isManualReconnectingRef.current) {
          return;
        }
        if (chatStateRef.current === "SEARCHING") {
          setStatusMessage("Connection interrupted. Reconnecting...");
          if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            return;
          }
          if (autoReconnectTimerRef.current) clearTimeout(autoReconnectTimerRef.current);
          autoReconnectTimerRef.current = setTimeout(() => {
            autoReconnectTimerRef.current = null;
            if (chatStateRef.current === "SEARCHING") {
              startMatchingRef.current(currentRadiusRef.current, true);
            }
          }, 1200);
          return;
        }
        setChatState("ERROR");
        setStatusMessage("Connection failed. Check worker server.");
      };
    },
    [userId, displayName, token, userLat, userLng, closeCurrentSocket, connectToRoom, startHeartbeat, handleSearchTimeout]
  );

  startMatchingRef.current = startMatching;

  const sendMessage = useCallback(
    (text: string, replyTo?: MessageReplyInfo) => {
      const trimmed = text.trim();
      if (!trimmed || chatStateRef.current !== "MATCHED" || partnerLeaveReasonRef.current) return;

      setInactivityWarningSeconds(null);

      const clientMsgId = `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const now = Date.now();

      // Always append message optimistically so it appears immediately even while reconnecting
      setMessages((prev) => [
        ...prev,
        {
          id: clientMsgId,
          clientMsgId,
          senderId: userId || "",
          isSelf: true,
          text: trimmed,
          timestamp: now,
          status: "sending",
          replyTo,
        },
      ]);

      const socketOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;

      if (!socketOpen) {
        outboundQueueRef.current.push({ clientMsgId, text: trimmed, replyTo });
        setIsReconnecting(true);
        setStatusMessage("Reconnecting to send message...");

        const timer = setTimeout(() => {
          outboundQueueRef.current = outboundQueueRef.current.filter((q) => q.clientMsgId !== clientMsgId);
          setMessages((prev) =>
            prev.map((msg) =>
              msg.clientMsgId === clientMsgId && msg.status === "sending"
                ? { ...msg, status: "failed" }
                : msg
            )
          );
          pendingAcksRef.current.delete(clientMsgId);
        }, 15000);
        pendingAcksRef.current.set(clientMsgId, timer);

        if (
          activeMatchIdRef.current &&
          (!wsRef.current || wsRef.current.readyState !== WebSocket.CONNECTING)
        ) {
          connectToRoom(activeMatchIdRef.current, true);
        }
        return;
      }

      sendTyping(false);

      const timer = setTimeout(() => {
        setMessages((prev) =>
          prev.map((msg) => {
            if (msg.clientMsgId === clientMsgId && msg.status === "sending") {
              // If websocket remained healthy and open, message was transmitted successfully
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                return { ...msg, status: "sent" };
              }
              return { ...msg, status: "failed" };
            }
            return msg;
          })
        );
        pendingAcksRef.current.delete(clientMsgId);
      }, 800);
      pendingAcksRef.current.set(clientMsgId, timer);

      const sendPayload = {
        type: "message",
        text: trimmed,
        clientMsgId,
        replyTo,
      };

      try {
        wsRef.current!.send(JSON.stringify(sendPayload));
      } catch (err) {
        console.error("Failed to send message:", err);
        clearTimeout(timer);
        pendingAcksRef.current.delete(clientMsgId);
        setMessages((prev) =>
          prev.map((msg) =>
            msg.clientMsgId === clientMsgId ? { ...msg, status: "failed" } : msg
          )
        );
      }
    },
    [userId, sendTyping, connectToRoom]
  );

  const skip = useCallback(() => {
    sendTyping(false);
    clearActiveMatchCache();
    setPartnerDisconnectSeconds(null);
    setDisconnectNotice(null);
    if (autoReconnectTimerRef.current) {
      clearTimeout(autoReconnectTimerRef.current);
      autoReconnectTimerRef.current = null;
    }
    if (roomResumeTimerRef.current) {
      clearTimeout(roomResumeTimerRef.current);
      roomResumeTimerRef.current = null;
    }
    if (searchTimeoutTimerRef.current) {
      clearTimeout(searchTimeoutTimerRef.current);
      searchTimeoutTimerRef.current = null;
    }
    if (activeMatchIdRef.current) {
      updateMatchLogEnd(activeMatchIdRef.current, "self_skip");
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && chatState === "MATCHED") {
      try {
        wsRef.current.send(JSON.stringify({ type: "skip" }));
      } catch (e) {
        console.error("Skip send error:", e);
      }
    }
    startMatching(currentRadiusRef.current);
  }, [chatState, sendTyping, startMatching]);

  const leave = useCallback(() => {
    sendTyping(false);
    clearActiveMatchCache();
    hasEnteredMatchedChatRef.current = false;
    if (autoReconnectTimerRef.current) {
      clearTimeout(autoReconnectTimerRef.current);
      autoReconnectTimerRef.current = null;
    }
    if (roomResumeTimerRef.current) {
      clearTimeout(roomResumeTimerRef.current);
      roomResumeTimerRef.current = null;
    }
    if (searchTimeoutTimerRef.current) {
      clearTimeout(searchTimeoutTimerRef.current);
      searchTimeoutTimerRef.current = null;
    }
    if (activeMatchIdRef.current) {
      updateMatchLogEnd(activeMatchIdRef.current, "self_leave");
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && chatState === "MATCHED") {
      try {
        wsRef.current.send(JSON.stringify({ type: "leave" }));
      } catch (e) {
        console.error("Leave send error:", e);
      }
    }
    isManualReconnectingRef.current = true;
    closeCurrentSocket();
    isManualReconnectingRef.current = false;
    outboundQueueRef.current = [];
    outboundReactionsRef.current = [];
    searchStartedAtRef.current = null;
    activeMatchIdRef.current = null;
    setIsReconnecting(false);
    setIsPartnerAway(false);
    setPartnerDisconnectSeconds(null);
    setDisconnectNotice(null);
    setIsSearchTimedOut(false);
    setInactivityWarningSeconds(null);
    setChatState("IDLE");
    setMessages([]);
    setPartner(null);
    setCurrentMatchId(null);
    setStatusMessage("");
    setPartnerLeaveReason(null);
    setIsPartnerTyping(false);
  }, [chatState, sendTyping, closeCurrentSocket]);

  const blockPartner = useCallback(
    async (targetId?: string) => {
      const idToBlock = targetId || partner?.userId;
      if (!idToBlock || !token) return false;

      blockedUserIdsRef.current.add(idToBlock);

      const isCurrentPartner = !targetId || targetId === partner?.userId;

      if (isCurrentPartner) {
        clearActiveMatchCache();
        setPartnerDisconnectSeconds(null);
        setDisconnectNotice(null);
        if (activeMatchIdRef.current) {
          updateMatchLogEnd(activeMatchIdRef.current, "self_skip");
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: "leave" }));
          } catch {}
        }
        closeCurrentSocket();
        setChatState("IDLE");
        setPartner(null);
        setCurrentMatchId(null);
        setMessages([]);
      }

      try {
        const res = await fetch(getApiUrl("/api/blocks"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ targetUserId: idToBlock }),
        });

        if (res.ok) {
          if (isCurrentPartner) {
            startMatching(currentRadiusRef.current);
          }
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [partner?.userId, token, closeCurrentSocket, startMatching]
  );

  const reportPartner = useCallback(
    async (reason: ReportReason, details?: string) => {
      const reportedUserId = partner?.userId;
      const reportedMatchId = currentMatchId;
      if (!reportedUserId || !reportedMatchId || !token) return false;

      // 1. Immediately track as reported in session so user cannot be rematched
      sessionReportedUsersRef.current.add(reportedUserId);
      markMatchReported(reportedMatchId);
      markUserReported(reportedUserId);

      // 2. Cleanly end current room connection
      clearActiveMatchCache();
      setPartnerDisconnectSeconds(null);
      setDisconnectNotice(null);
      if (activeMatchIdRef.current) {
        updateMatchLogEnd(activeMatchIdRef.current, "self_skip");
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: "leave" }));
        } catch {}
      }
      closeCurrentSocket();
      setChatState("IDLE");
      setPartner(null);
      setCurrentMatchId(null);
      setMessages([]);
      setStatusMessage("Submitting safety report...");

      try {
        const res = await fetch(getApiUrl("/api/reports"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            reportedUserId,
            matchId: reportedMatchId,
            reason,
            details,
          }),
        });

        if (res.ok || res.status === 409) {
          startMatching(currentRadiusRef.current);
          return true;
        } else {
          setStatusMessage("Report failed to submit.");
          return false;
        }
      } catch (err) {
        console.error("Report submit error:", err);
        startMatching(currentRadiusRef.current);
        return false;
      }
    },
    [partner?.userId, currentMatchId, token, closeCurrentSocket, startMatching]
  );

  const reportPastMatch = useCallback(
    async (matchId: string, reportedUserId: string, reason: ReportReason, details?: string) => {
      if (!token) return false;
      sessionReportedUsersRef.current.add(reportedUserId);
      markMatchReported(matchId);
      markUserReported(reportedUserId);

      try {
        const res = await fetch(getApiUrl("/api/reports"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            reportedUserId,
            matchId,
            reason,
            details,
          }),
        });

        return res.ok || res.status === 409;
      } catch {
        return false;
      }
    },
    [token]
  );

  // Toggle a reaction emoji on a message
  const toggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!userId || chatStateRef.current !== "MATCHED" || partnerLeaveReasonRef.current) {
        return;
      }

      setInactivityWarningSeconds(null);

      // Optimistically update local message state
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id === messageId || msg.clientMsgId === messageId) {
            const nextReactions = toggleEmojiInReactions(msg.reactions, emoji, userId);
            return { ...msg, reactions: nextReactions };
          }
          return msg;
        })
      );

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        outboundReactionsRef.current.push({ messageId, emoji });
        if (
          activeMatchIdRef.current &&
          (!wsRef.current || wsRef.current.readyState !== WebSocket.CONNECTING)
        ) {
          connectToRoom(activeMatchIdRef.current, true);
        }
        return;
      }

      try {
        wsRef.current.send(
          JSON.stringify({
            type: "reaction",
            messageId,
            emoji,
          })
        );
      } catch (err) {
        console.error("Failed to send reaction:", err);
        outboundReactionsRef.current.push({ messageId, emoji });
      }
    },
    [userId, connectToRoom]
  );

  // Start 12s disconnect grace & save active match cache when closing/refreshing tab or browser
  useEffect(() => {
    const triggerUnloadGrace = () => {
      if (
        chatStateRef.current === "MATCHED" &&
        activeMatchIdRef.current &&
        !partnerLeaveReasonRef.current
      ) {
        const now = Date.now();
        if (now - sentUnloadBeaconRef.current < 1000) return;
        sentUnloadBeaconRef.current = now;

        if (userIdRef.current && partnerRef.current) {
          saveActiveMatchCache(activeMatchIdRef.current, userIdRef.current, partnerRef.current);
        }

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: "client_unload" }));
          } catch {}
        }
        if (token) {
          try {
            const clientParam = clientIdRef.current
              ? `?clientId=${encodeURIComponent(clientIdRef.current)}`
              : "";
            fetch(getApiUrl(`/api/room/${activeMatchIdRef.current}/leave${clientParam}`), {
              method: "POST",
              keepalive: true,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            }).catch(() => {});
          } catch {}
        }
      }
    };

    const handlePageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) {
        triggerUnloadGrace();
      }
    };

    window.addEventListener("beforeunload", triggerUnloadGrace);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", triggerUnloadGrace);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [token]);

  // Handle mobile backgrounding, sleep resume, and network recovery
  useEffect(() => {
    const handleNetworkOrVisibilityResume = () => {
      if (document.visibilityState === "hidden") {
        if (
          chatStateRef.current === "MATCHED" &&
          activeMatchIdRef.current &&
          !partnerLeaveReasonRef.current
        ) {
          if (userIdRef.current && partnerRef.current) {
            saveActiveMatchCache(activeMatchIdRef.current, userIdRef.current, partnerRef.current);
          }
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            try {
              wsRef.current.send(JSON.stringify({ type: "client_background" }));
            } catch {}
          }
        }
        return;
      }

      lastHeartbeatResponseRef.current = Date.now();

      if (
        chatStateRef.current === "MATCHED" &&
        activeMatchIdRef.current &&
        !partnerLeaveReasonRef.current
      ) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: "client_foreground" }));
            wsRef.current.send(JSON.stringify({ type: "ping" }));
          } catch {
            connectToRoom(activeMatchIdRef.current, true);
          }
        } else if (!wsRef.current || wsRef.current.readyState !== WebSocket.CONNECTING) {
          roomReconnectAttemptsRef.current = 0;
          connectToRoom(activeMatchIdRef.current, true);
        }
        return;
      }

      if (chatStateRef.current === "SEARCHING") {
        if (
          searchStartedAtRef.current &&
          Date.now() - searchStartedAtRef.current >= SEARCH_TIMEOUT_MS
        ) {
          handleSearchTimeout();
          return;
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: "ping" }));
          } catch {
            startMatching(currentRadiusRef.current, true);
          }
        } else {
          startMatching(currentRadiusRef.current, true);
        }
      }
    };

    window.addEventListener("online", handleNetworkOrVisibilityResume);
    window.addEventListener("pageshow", handleNetworkOrVisibilityResume);
    window.addEventListener("focus", handleNetworkOrVisibilityResume);
    document.addEventListener("visibilitychange", handleNetworkOrVisibilityResume);

    return () => {
      window.removeEventListener("online", handleNetworkOrVisibilityResume);
      window.removeEventListener("pageshow", handleNetworkOrVisibilityResume);
      window.removeEventListener("focus", handleNetworkOrVisibilityResume);
      document.removeEventListener("visibilitychange", handleNetworkOrVisibilityResume);
    };
  }, [connectToRoom, startMatching, handleSearchTimeout]);

  // Auto-resume recent match if user reopens or refreshes within the 12s grace window
  useEffect(() => {
    if (!userId || !token) {
      if (!userId) {
        clearActiveMatchCache();
      }
      return;
    }

    if (
      chatStateRef.current === "MATCHED" &&
      activeMatchIdRef.current &&
      !partnerLeaveReasonRef.current &&
      !wsRef.current
    ) {
      connectToRoom(activeMatchIdRef.current, true);
      return;
    }

    if (chatStateRef.current !== "IDLE" || activeMatchIdRef.current) return;
    const saved = readActiveMatchCache(userId);
    if (!saved) return;

    setPartner(saved.partner);
    setCurrentMatchId(saved.matchId);
    activeMatchIdRef.current = saved.matchId;
    setChatState("MATCHED");
    setIsReconnecting(true);
    setStatusMessage("Reconnecting to chat...");
    connectToRoom(saved.matchId, true);
  }, [userId, token, connectToRoom]);

  useEffect(() => {
    if (inactivityWarningSeconds === null || inactivityWarningSeconds <= 0) return;
    const id = setTimeout(() => {
      setInactivityWarningSeconds((prev) => (prev !== null && prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(id);
  }, [inactivityWarningSeconds]);

  useEffect(() => {
    if (partnerDisconnectSeconds === null || partnerDisconnectSeconds <= 0) return;
    const id = setTimeout(() => {
      setPartnerDisconnectSeconds((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(id);
  }, [partnerDisconnectSeconds]);

  useEffect(() => {
    if (!disconnectNotice) return;
    const id = setTimeout(() => {
      setDisconnectNotice(null);
    }, 3500);
    return () => clearTimeout(id);
  }, [disconnectNotice]);

  useEffect(() => {
    return () => {
      closeCurrentSocket();
    };
  }, [closeCurrentSocket]);

  return {
    chatState,
    messages,
    partner,
    currentMatchId,
    statusMessage,
    partnerLeaveReason,
    queueCount,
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
  };
}
