import { DurableObject } from "cloudflare:workers";
import type { Env } from "../types";

interface MessageRateBucket {
  timestamps: number[];
}

type EndReason = "skip" | "leave" | "disconnect" | "inactivity";

interface MatchContext {
  matchId: string;
  userA: string;
  userB: string;
  createdAt: number;
  lastActivityAt?: number;
  userLastSeen?: Record<string, number>;
  backgroundedUsers?: Record<string, boolean>;
  inactivityWarned?: boolean;
  endedAt: number | null;
  endReason?: EndReason;
}

interface PendingMessage {
  payload: string;
  senderId: string;
}

interface SocketAttachment {
  socketId: string;
  userId: string;
  displayName: string;
  matchId: string;
  clientId?: string;
}

interface RoomHistoryItem {
  id: string;
  clientMsgId?: string;
  senderId: string;
  text: string;
  timestamp: number;
  replyTo?: { id: string; senderId: string; senderName?: string; text: string };
  reactions?: Record<string, string[]>;
}

// Grace period before disconnecting after closing browser or foreground internet drop (12 seconds)
const DISCONNECT_GRACE_MS = 12_000;
// Treat a foregrounded socket with no heartbeat/traffic for 10s as lost internet and start the 12s countdown
const STALE_HEARTBEAT_MS = 10_000;
// Automatically warn at 2m30s and close chat after 3m00s of no messages, reactions, or typing
const INACTIVITY_WARNING_MS = 150_000;
const INACTIVITY_TIMEOUT_MS = 180_000;
const MAX_PENDING_MESSAGES = 30;
const MAX_RECENT_ACKS = 20;
const MAX_ROOM_HISTORY = 50;

interface RecentClientAck {
  clientMsgId: string;
  senderId: string;
  id: string;
  timestamp: number;
}

export class MatchRoomDO extends DurableObject<Env> {
  private rateLimits: Map<string, MessageRateBucket> = new Map();
  private matchContext: MatchContext | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async getMatchContext(): Promise<MatchContext | null> {
    if (!this.matchContext) {
      this.matchContext = (await this.ctx.storage.get<MatchContext>("matchContext")) || null;
    }
    return this.matchContext;
  }

  private async getPendingMessages(): Promise<PendingMessage[]> {
    return (await this.ctx.storage.get<PendingMessage[]>("pendingMessages")) || [];
  }

  private async setPendingMessages(items: PendingMessage[]): Promise<void> {
    if (items.length === 0) {
      await this.ctx.storage.delete("pendingMessages");
    } else {
      await this.ctx.storage.put("pendingMessages", items.slice(-MAX_PENDING_MESSAGES));
    }
  }

  private async getRecentAcks(): Promise<RecentClientAck[]> {
    return (await this.ctx.storage.get<RecentClientAck[]>("recentAcks")) || [];
  }

  private async getRoomHistory(): Promise<RoomHistoryItem[]> {
    return (await this.ctx.storage.get<RoomHistoryItem[]>("roomHistory")) || [];
  }

  private async appendRoomHistoryMessage(item: RoomHistoryItem): Promise<void> {
    const history = await this.getRoomHistory();
    if (history.some((m) => m.id === item.id)) return;
    history.push(item);
    await this.ctx.storage.put("roomHistory", history.slice(-MAX_ROOM_HISTORY));
  }

  private async toggleRoomHistoryReaction(
    messageId: string,
    emoji: string,
    userId: string
  ): Promise<void> {
    const history = await this.getRoomHistory();
    const target = history.find((m) => m.id === messageId || m.clientMsgId === messageId);
    if (!target) return;

    const reactions = { ...(target.reactions || {}) };
    const users = reactions[emoji] ? [...reactions[emoji]] : [];
    const idx = users.indexOf(userId);
    if (idx !== -1) {
      users.splice(idx, 1);
    } else {
      users.push(userId);
    }
    if (users.length === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = users;
    }
    target.reactions = reactions;
    await this.ctx.storage.put("roomHistory", history);
  }

  private async recordRecentAck(ack: RecentClientAck): Promise<void> {
    const existing = await this.getRecentAcks();
    if (existing.some((a) => a.clientMsgId === ack.clientMsgId)) return;
    existing.push(ack);
    await this.ctx.storage.put("recentAcks", existing.slice(-MAX_RECENT_ACKS));
  }

  private async getDisconnectGrace(): Promise<Record<string, number>> {
    return (await this.ctx.storage.get<Record<string, number>>("disconnectGrace")) || {};
  }

  private async syncRoomAlarm(graceOverride?: Record<string, number>): Promise<void> {
    const matchCtx = await this.getMatchContext();
    const grace = graceOverride ?? (await this.getDisconnectGrace());
    const graceKeys = Object.keys(grace);

    if (graceKeys.length === 0) {
      await this.ctx.storage.delete("disconnectGrace");
    } else {
      await this.ctx.storage.put("disconnectGrace", grace);
    }

    if (!matchCtx || matchCtx.endedAt !== null) {
      await this.ctx.storage.delete("disconnectGrace");
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const deadlines: number[] = Object.values(grace);
    const lastSeenMap = matchCtx.userLastSeen || {};
    const bgMap = matchCtx.backgroundedUsers || {};
    for (const uid of [matchCtx.userA, matchCtx.userB]) {
      if (uid && !(uid in grace) && !bgMap[uid]) {
        const seenAt = lastSeenMap[uid] || matchCtx.createdAt;
        deadlines.push(seenAt + STALE_HEARTBEAT_MS);
      }
    }

    const lastActivity = matchCtx.lastActivityAt || matchCtx.createdAt;
    const inactivityDeadline = matchCtx.inactivityWarned
      ? lastActivity + INACTIVITY_TIMEOUT_MS
      : lastActivity + INACTIVITY_WARNING_MS;
    deadlines.push(inactivityDeadline);

    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  private notifyPartnerStatus(
    userId: string,
    status: "away" | "online" | "reconnecting",
    disconnectSeconds?: number,
    excludeWs?: WebSocket
  ) {
    const payload = JSON.stringify({
      type: "partner_status",
      status,
      ...(typeof disconnectSeconds === "number" ? { disconnectSeconds } : {}),
    });
    for (const socket of this.ctx.getWebSockets()) {
      if ((excludeWs && socket === excludeWs) || socket.readyState !== 1) continue;
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (att?.userId && att.userId !== userId) {
        try {
          socket.send(payload);
        } catch {}
      }
    }
  }

  private async startUserDisconnectGrace(
    userId: string,
    graceOverride?: Record<string, number>,
    excludeWs?: WebSocket
  ): Promise<void> {
    const matchCtx = await this.getMatchContext();
    if (!matchCtx || matchCtx.endedAt !== null) return;

    if (matchCtx.backgroundedUsers?.[userId]) {
      matchCtx.backgroundedUsers = { ...matchCtx.backgroundedUsers, [userId]: false };
      this.matchContext = matchCtx;
      await this.ctx.storage.put("matchContext", matchCtx);
    }

    const grace = graceOverride ? { ...graceOverride } : await this.getDisconnectGrace();
    if (!(userId in grace)) {
      grace[userId] = Date.now() + DISCONNECT_GRACE_MS;
    }
    await this.syncRoomAlarm(grace);

    const remainingSeconds = Math.max(1, Math.ceil((grace[userId] - Date.now()) / 1000));
    this.notifyPartnerStatus(userId, "reconnecting", remainingSeconds, excludeWs);
  }

  private async recordUserHeartbeat(userId: string): Promise<void> {
    if (!userId) return;
    const matchCtx = await this.getMatchContext();
    if (!matchCtx || matchCtx.endedAt !== null) return;

    const now = Date.now();
    const lastSeenMap = matchCtx.userLastSeen || {};
    const prevSeen = lastSeenMap[userId] || 0;
    const wasBackgrounded = Boolean(matchCtx.backgroundedUsers?.[userId]);
    if (!wasBackgrounded && now - prevSeen < 3_500) return;

    matchCtx.userLastSeen = {
      ...lastSeenMap,
      [userId]: now,
    };
    if (wasBackgrounded) {
      matchCtx.backgroundedUsers = { ...(matchCtx.backgroundedUsers || {}), [userId]: false };
    }
    this.matchContext = matchCtx;
    await this.ctx.storage.put("matchContext", matchCtx);
    await this.clearUserGrace(userId);
    await this.syncRoomAlarm();
    if (wasBackgrounded) {
      this.notifyPartnerStatus(userId, "online");
    }
  }

  private async touchActivity(forceImmediate = false, userId?: string): Promise<void> {
    const matchCtx = await this.getMatchContext();
    if (!matchCtx || matchCtx.endedAt !== null) return;

    const now = Date.now();
    const prevActivity = matchCtx.lastActivityAt || matchCtx.createdAt;
    const wasBackgrounded = Boolean(userId && matchCtx.backgroundedUsers?.[userId]);
    if (!forceImmediate && !matchCtx.inactivityWarned && !wasBackgrounded && now - prevActivity < 10_000) {
      return;
    }

    matchCtx.lastActivityAt = now;
    matchCtx.inactivityWarned = false;
    if (userId) {
      matchCtx.userLastSeen = {
        ...(matchCtx.userLastSeen || {}),
        [userId]: now,
      };
      if (wasBackgrounded) {
        matchCtx.backgroundedUsers = { ...(matchCtx.backgroundedUsers || {}), [userId]: false };
      }
    }
    this.matchContext = matchCtx;
    await this.ctx.storage.put("matchContext", matchCtx);
    await this.syncRoomAlarm();
    if (userId && wasBackgrounded) {
      this.notifyPartnerStatus(userId, "online");
    }
  }

  private async clearUserGrace(userId: string): Promise<void> {
    const grace = await this.getDisconnectGrace();
    if (userId in grace) {
      delete grace[userId];
      await this.syncRoomAlarm(grace);
    }
  }

  private hasOpenSocketForUser(userId: string, excludeWs?: WebSocket): boolean {
    const sockets = this.ctx.getWebSockets(userId);
    return sockets.some((s) => {
      if (excludeWs && s === excludeWs) return false;
      if (s.readyState !== 1) return false;
      const att = s.deserializeAttachment() as SocketAttachment | null;
      return Boolean(att && att.userId === userId);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // 0. Initialize match context directly from CampusMatcherDO (atomic & eliminates race condition)
    if (url.pathname === "/init_match" && request.method === "POST") {
      try {
        const body: { matchId: string; userA: string; userB: string } = await request.json();
        let matchCtx = await this.getMatchContext();
        if (!matchCtx) {
          const now = Date.now();
          matchCtx = {
            matchId: body.matchId,
            userA: body.userA,
            userB: body.userB,
            createdAt: now,
            lastActivityAt: now,
            userLastSeen: {
              ...(body.userA ? { [body.userA]: now } : {}),
              ...(body.userB ? { [body.userB]: now } : {}),
            },
            endedAt: null,
          };
          this.matchContext = matchCtx;
          await this.ctx.storage.put("matchContext", matchCtx);
          this.ctx.waitUntil(this.syncRoomAlarm());
        }
        return new Response(JSON.stringify({ success: true, matchContext: this.matchContext }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500 });
      }
    }

    // 1. WebSocket Upgrade for active chat session
    if (request.headers.get("Upgrade") === "websocket") {
      const userId = url.searchParams.get("userId") || "";
      const displayName = url.searchParams.get("displayName") || "Anonymous";
      const matchId = url.searchParams.get("matchId") || "";
      const clientId = url.searchParams.get("clientId") || "";

      if (!userId || !matchId) {
        return new Response("Missing parameters", { status: 400 });
      }

      let matchCtx = await this.getMatchContext();

      // Check participant authorization & enforce strict 2-user capacity
      const now = Date.now();
      if (!matchCtx) {
        matchCtx = {
          matchId,
          userA: userId,
          userB: "",
          createdAt: now,
          lastActivityAt: now,
          userLastSeen: { [userId]: now },
          endedAt: null,
        };
        this.matchContext = matchCtx;
        await this.ctx.storage.put("matchContext", matchCtx);
      } else if (!matchCtx.userB && matchCtx.userA !== userId && matchCtx.endedAt === null) {
        matchCtx.userB = userId;
        matchCtx.userLastSeen = { ...(matchCtx.userLastSeen || {}), [userId]: now };
        this.matchContext = matchCtx;
        await this.ctx.storage.put("matchContext", matchCtx);
      } else if (userId !== matchCtx.userA && userId !== matchCtx.userB) {
        return new Response("Unauthorized: Match room is full (maximum 2 participants)", { status: 403 });
      } else if (matchCtx.endedAt === null) {
        matchCtx.userLastSeen = { ...(matchCtx.userLastSeen || {}), [userId]: now };
        if (matchCtx.backgroundedUsers?.[userId]) {
          matchCtx.backgroundedUsers = { ...matchCtx.backgroundedUsers, [userId]: false };
        }
        this.matchContext = matchCtx;
        this.ctx.waitUntil(this.ctx.storage.put("matchContext", matchCtx));
      }

      // If match already ended while user was backgrounded, accept briefly to deliver exact end reason cleanly
      if (matchCtx.endedAt !== null) {
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        server.serializeAttachment(null);
        this.ctx.acceptWebSocket(server);
        queueMicrotask(() => {
          try {
            server.send(
              JSON.stringify({
                type: "partner_skipped",
                reason: matchCtx?.endReason || "disconnect",
                message: "The chat session has ended.",
              })
            );
            server.close(1000, "Session ended");
          } catch {}
        });
        return new Response(null, { status: 101, webSocket: client });
      }

      // Clear any pending background-disconnect grace timer for this returning user & ensure inactivity alarm is armed
      await this.clearUserGrace(userId);
      this.ctx.waitUntil(this.syncRoomAlarm());

      // Deduplicate only sockets belonging to the same browser tab/clientId so other devices stay connected
      const existingSockets = this.ctx.getWebSockets(userId);
      for (const oldWs of existingSockets) {
        const oldAtt = oldWs.deserializeAttachment() as SocketAttachment | null;
        const isSameDeviceTab = clientId
          ? oldAtt?.clientId === clientId
          : !oldAtt?.clientId;
        if (isSameDeviceTab) {
          try {
            oldWs.serializeAttachment(null);
            oldWs.close(1000, "Replaced by newer tab connection");
          } catch {}
        }
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Persist unique socketId + clientId in attachment on server WebSocket for multi-device & hibernation resilience
      const socketId = `ws_${crypto.randomUUID()}`;
      const attachment: SocketAttachment = {
        socketId,
        userId,
        displayName,
        matchId,
        ...(clientId ? { clientId } : {}),
      };
      server.serializeAttachment(attachment);
      this.ctx.acceptWebSocket(server, [userId, socketId]);

      // Read buffered messages, recent acks, active session history, and partner grace in parallel
      const [buffered, allRecentAcks, roomHistory, currentGrace] = await Promise.all([
        this.getPendingMessages(),
        this.getRecentAcks(),
        this.getRoomHistory(),
        this.getDisconnectGrace(),
      ]);
      const forThisUser: PendingMessage[] = [];
      const remaining: PendingMessage[] = [];
      for (const item of buffered) {
        if (item.senderId !== userId) {
          forThisUser.push(item);
        } else {
          remaining.push(item);
        }
      }
      if (forThisUser.length > 0) {
        this.ctx.waitUntil(this.setPendingMessages(remaining));
      }

      const recentAcks = allRecentAcks.filter((a) => a.senderId === userId);

      // Deliver chat_ready, session history, replay acks + buffered messages, and broadcast online status
      queueMicrotask(() => {
        try {
          server.send(
            JSON.stringify({
              type: "chat_ready",
              matchId,
              userId,
            })
          );

          if (roomHistory.length > 0) {
            server.send(
              JSON.stringify({
                type: "room_history",
                messages: roomHistory,
              })
            );
          }

          for (const ack of recentAcks) {
            try {
              server.send(
                JSON.stringify({
                  type: "message_ack",
                  clientMsgId: ack.clientMsgId,
                  id: ack.id,
                  timestamp: ack.timestamp,
                })
              );
            } catch {}
          }

          for (const item of forThisUser) {
            try {
              server.send(item.payload);
            } catch {}
          }

          const activeSockets = this.ctx.getWebSockets();
          const uniqueUserIds = new Set<string>();
          for (const s of activeSockets) {
            if (s.readyState === 1) {
              const att = s.deserializeAttachment() as SocketAttachment | null;
              if (att?.userId) uniqueUserIds.add(att.userId);
            }
          }

          // Always let the other participant know this user is online again
          this.notifyPartnerStatus(userId, "online");

          const otherUserId = userId === matchCtx.userA ? matchCtx.userB : matchCtx.userA;
          if (otherUserId && otherUserId in currentGrace) {
            const remSecs = Math.max(1, Math.ceil((currentGrace[otherUserId] - Date.now()) / 1000));
            server.send(
              JSON.stringify({
                type: "partner_status",
                status: "reconnecting",
                disconnectSeconds: remSecs,
              })
            );
          } else if (otherUserId && matchCtx.backgroundedUsers?.[otherUserId]) {
            server.send(JSON.stringify({ type: "partner_status", status: "away" }));
          } else if (uniqueUserIds.size >= 2) {
            server.send(JSON.stringify({ type: "partner_status", status: "online" }));
            this.broadcast({
              type: "partner_connected",
              message: "You are now chatting! Say hello.",
            });
          } else if (otherUserId) {
            // Partner connected first or is active
            this.broadcast({
              type: "partner_connected",
              message: "You are now chatting! Say hello.",
            });
          }

          if (matchCtx.inactivityWarned) {
            const lastActivity = matchCtx.lastActivityAt || matchCtx.createdAt;
            const remainingSeconds = Math.max(
              1,
              Math.ceil((lastActivity + INACTIVITY_TIMEOUT_MS - Date.now()) / 1000)
            );
            server.send(JSON.stringify({ type: "inactivity_warning", remainingSeconds }));
          }
        } catch (e) {
          console.error("Partner connected broadcast error:", e);
        }
      });

      return new Response(null, { status: 101, webSocket: client });
    }

    // 2. Active status check (used by CampusMatcherDO before replaying missed match_found)
    if (url.pathname === "/status") {
      const matchCtx = await this.getMatchContext();
      return new Response(
        JSON.stringify({ active: Boolean(matchCtx && matchCtx.endedAt === null) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // 3. Context verification endpoint for context-bound reporting
    if (url.pathname === "/verify_match" && request.method === "POST") {
      const body: { reporterId: string; reportedId: string } = await request.json();
      const matchCtx = await this.getMatchContext();

      if (!matchCtx) {
        return new Response(JSON.stringify({ valid: false, reason: "Match not found" }), {
          status: 404,
        });
      }

      const { userA, userB, endedAt } = matchCtx;
      const isParticipants =
        (userA === body.reporterId && userB === body.reportedId) ||
        (userB === body.reporterId && userA === body.reportedId);

      if (!isParticipants) {
        return new Response(
          JSON.stringify({ valid: false, reason: "Users were not matched in this room" }),
          { status: 400 }
        );
      }

      // Check grace period: valid if active or ended within last 24 hours (86,400,000 ms)
      if (endedAt && Date.now() - endedAt > 86400000) {
        return new Response(
          JSON.stringify({ valid: false, reason: "Reporting window expired (24 hours exceeded)" }),
          { status: 400 }
        );
      }

      return new Response(JSON.stringify({ valid: true, matchId: matchCtx.matchId }), {
        status: 200,
      });
    }

    // 3. Room termination endpoint when reported, blocked, or unloaded
    if (url.pathname === "/end_room" && request.method === "POST") {
      try {
        const body: { reason?: string; initiatorId?: string; clientId?: string } = await request.json();
        const reason: EndReason = body.reason === "reported" ? "leave" : "disconnect";
        const matchCtx = await this.getMatchContext();
        if (!matchCtx) {
          return new Response(JSON.stringify({ success: false, error: "Match not found" }), { status: 404 });
        }
        if (body.initiatorId && body.initiatorId !== matchCtx.userA && body.initiatorId !== matchCtx.userB) {
          return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), { status: 403 });
        }

        // Handle browser refresh/tab close: keep alive if another device is open, otherwise start 12s grace countdown
        if (body.reason === "unload" && body.initiatorId) {
          const userSockets = this.ctx.getWebSockets(body.initiatorId);
          const hasOtherDeviceOpen = userSockets.some((s) => {
            if (s.readyState !== 1) return false;
            const att = s.deserializeAttachment() as SocketAttachment | null;
            if (!att || att.userId !== body.initiatorId) return false;
            if (body.clientId && att.clientId === body.clientId) return false;
            return Boolean(body.clientId && att.clientId !== body.clientId);
          });

          for (const s of userSockets) {
            const att = s.deserializeAttachment() as SocketAttachment | null;
            if (!body.clientId || att?.clientId === body.clientId) {
              try {
                s.serializeAttachment(null);
                s.close(1000, "Tab closed");
              } catch {}
            }
          }

          if (hasOtherDeviceOpen) {
            return new Response(JSON.stringify({ success: true, multiDeviceKeptAlive: true }));
          }

          if (matchCtx.endedAt === null) {
            await this.startUserDisconnectGrace(body.initiatorId);
          }
          return new Response(JSON.stringify({ success: true, graceStarted: true }));
        }

        if (!matchCtx.endedAt) {
          matchCtx.endedAt = Date.now();
          matchCtx.endReason = reason;
          await this.ctx.storage.put("matchContext", matchCtx);
        }
        await this.syncRoomAlarm({});
        await this.setPendingMessages([]);
        await this.ctx.storage.delete("recentAcks");
        await this.ctx.storage.delete("roomHistory");

        this.broadcast({
          type: "partner_skipped",
          reason,
          message: "The chat session has ended.",
        });
        const sockets = this.ctx.getWebSockets();
        for (const ws of sockets) {
          try {
            ws.serializeAttachment(null);
            ws.close(1000, "Session ended");
          } catch {}
        }
        return new Response(JSON.stringify({ success: true }));
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500 });
      }
    }

    return new Response("MatchRoomDO Active", { status: 200 });
  }

  async alarm() {
    const matchCtx = await this.getMatchContext();
    const grace = await this.getDisconnectGrace();

    if (!matchCtx || matchCtx.endedAt !== null) {
      await this.syncRoomAlarm({});
      await this.setPendingMessages([]);
      await this.ctx.storage.delete("roomHistory");
      return;
    }

    const now = Date.now();
    let disconnectedUserId: string | null = null;
    const remainingGrace: Record<string, number> = {};

    for (const [uid, deadline] of Object.entries(grace)) {
      if (this.hasOpenSocketForUser(uid)) {
        // User reconnected before alarm fired
        continue;
      }
      if (now >= deadline) {
        disconnectedUserId = uid;
      } else {
        remainingGrace[uid] = deadline;
      }
    }

    if (disconnectedUserId) {
      await this.endSessionForDisconnect(disconnectedUserId);
      return;
    }

    const lastSeenMap = matchCtx.userLastSeen || {};
    const bgMap = matchCtx.backgroundedUsers || {};
    for (const uid of [matchCtx.userA, matchCtx.userB]) {
      if (uid && !(uid in remainingGrace) && !bgMap[uid]) {
        const seenAt = lastSeenMap[uid] || matchCtx.createdAt;
        if (now >= seenAt + STALE_HEARTBEAT_MS) {
          for (const s of this.ctx.getWebSockets(uid)) {
            try {
              s.serializeAttachment(null);
              s.close(1000, "Heartbeat lost");
            } catch {}
          }
          await this.startUserDisconnectGrace(uid, remainingGrace);
          return;
        }
      }
    }

    const lastActivity = matchCtx.lastActivityAt || matchCtx.createdAt;
    if (now >= lastActivity + INACTIVITY_TIMEOUT_MS) {
      await this.endSessionForInactivity();
      return;
    }

    if (!matchCtx.inactivityWarned && now >= lastActivity + INACTIVITY_WARNING_MS) {
      matchCtx.inactivityWarned = true;
      this.matchContext = matchCtx;
      await this.ctx.storage.put("matchContext", matchCtx);
      const remainingSeconds = Math.max(
        1,
        Math.ceil((lastActivity + INACTIVITY_TIMEOUT_MS - now) / 1000)
      );
      this.broadcast({
        type: "inactivity_warning",
        remainingSeconds,
      });
    }

    await this.syncRoomAlarm(remainingGrace);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    try {
      const data = typeof message === "string" ? JSON.parse(message) : {};

      const attachment = ws.deserializeAttachment() as SocketAttachment | null;
      const currentSocketId = attachment?.socketId;
      const senderTags = this.ctx.getTags(ws);
      const senderId = senderTags[0] || attachment?.userId || "";

      // Keepalive ping/pong handler (updates liveness without resetting 3m chat inactivity)
      if (data.type === "ping") {
        if (senderId) {
          this.ctx.waitUntil(this.recordUserHeartbeat(senderId));
        }
        try {
          ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
        } catch {}
        return;
      }

      if (!senderId) return;

      const matchCtx = await this.getMatchContext();
      if (!matchCtx || matchCtx.endedAt !== null) return;
      if (senderId !== matchCtx.userA && senderId !== matchCtx.userB) return;

      if (data.type === "message") {
        const text = (data.text || "").trim();
        if (!text) return;

        // Message length limit (max 500 characters)
        if (text.length > 500) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Message exceeds maximum allowed length (500 chars).",
            })
          );
          return;
        }

        // Rate limiting: max 10 messages per 5 seconds sliding window
        if (!this.checkRateLimit(senderId)) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Rate limit exceeded. Please slow down.",
            })
          );
          return;
        }

        const clientMsgId = typeof data.clientMsgId === "string" ? data.clientMsgId.trim() : "";

        // Deduplicate retries of an already-processed clientMsgId (re-ack without double-delivering)
        if (clientMsgId) {
          const existingAck = (await this.getRecentAcks()).find(
            (a) => a.clientMsgId === clientMsgId && a.senderId === senderId
          );
          if (existingAck) {
            try {
              ws.send(
                JSON.stringify({
                  type: "message_ack",
                  clientMsgId: existingAck.clientMsgId,
                  id: existingAck.id,
                  timestamp: existingAck.timestamp,
                })
              );
            } catch {}
            return;
          }
        }

        const msgId = `msg_${crypto.randomUUID()}`;
        const now = Date.now();
        await this.touchActivity(true, senderId);

        // Parse & validate optional replyTo payload
        let replyTo: { id: string; senderId: string; senderName?: string; text: string } | undefined = undefined;
        if (data.replyTo && typeof data.replyTo === "object") {
          const rId = String(data.replyTo.id || "").trim();
          const rSenderId = String(data.replyTo.senderId || "").trim();
          const rSenderName = data.replyTo.senderName ? String(data.replyTo.senderName).slice(0, 50) : undefined;
          const rText = String(data.replyTo.text || "").trim().slice(0, 500);
          if (rId && rText) {
            replyTo = {
              id: rId,
              senderId: rSenderId,
              ...(rSenderName ? { senderName: rSenderName } : {}),
              text: rText,
            };
          }
        }

        // Forward to other participant(s), including clientMsgId so reactions always correlate cleanly
        const payload = JSON.stringify({
          type: "message",
          id: msgId,
          ...(clientMsgId ? { clientMsgId } : {}),
          senderId,
          text,
          timestamp: now,
          ...(replyTo ? { replyTo } : {}),
        });

        const activeSockets = this.ctx.getWebSockets();
        let forwardedToOther = false;
        for (const socket of activeSockets) {
          if (socket.readyState !== 1) continue;
          const targetAttachment = socket.deserializeAttachment() as SocketAttachment | null;
          const isCurrentSocket = currentSocketId
            ? targetAttachment?.socketId === currentSocketId
            : socket === ws;

          if (!isCurrentSocket) {
            try {
              socket.send(payload);
              forwardedToOther = true;
            } catch (e) {
              console.error("Message forwarding error:", e);
            }
          }
        }

        // If partner is temporarily backgrounded or mid-handshake, buffer message in DO storage
        if (!forwardedToOther) {
          const existing = await this.getPendingMessages();
          existing.push({ payload, senderId });
          await this.setPendingMessages(existing);
        }

        // Save to ephemeral active-session history (wiped on disconnect) & acknowledge receipt to sender socket
        this.ctx.waitUntil(
          this.appendRoomHistoryMessage({
            id: msgId,
            ...(clientMsgId ? { clientMsgId } : {}),
            senderId,
            text,
            timestamp: now,
            ...(replyTo ? { replyTo } : {}),
          })
        );
        if (clientMsgId) {
          await this.recordRecentAck({ clientMsgId, senderId, id: msgId, timestamp: now });
          try {
            ws.send(
              JSON.stringify({
                type: "message_ack",
                clientMsgId,
                id: msgId,
                timestamp: now,
              })
            );
          } catch (e) {
            console.error("Ack send error:", e);
          }
        }
      } else if (data.type === "reaction") {
        const messageId = String(data.messageId || "").trim();
        const emoji = String(data.emoji || "").trim();
        if (!messageId || !emoji) return;
        await this.touchActivity(true, senderId);
        this.ctx.waitUntil(this.toggleRoomHistoryReaction(messageId, emoji, senderId));

        const payload = JSON.stringify({
          type: "reaction",
          messageId,
          emoji,
          senderId,
        });

        const activeSockets = this.ctx.getWebSockets();
        let forwardedToOther = false;
        for (const socket of activeSockets) {
          if (socket.readyState !== 1) continue;
          const targetAttachment = socket.deserializeAttachment() as SocketAttachment | null;
          const isCurrentSocket = currentSocketId
            ? targetAttachment?.socketId === currentSocketId
            : socket === ws;

          if (!isCurrentSocket) {
            try {
              socket.send(payload);
              forwardedToOther = true;
            } catch (e) {
              console.error("Reaction forwarding error:", e);
            }
          }
        }

        // Buffer reaction if partner is temporarily backgrounded in Recents
        if (!forwardedToOther) {
          const existing = await this.getPendingMessages();
          existing.push({ payload, senderId });
          await this.setPendingMessages(existing);
        }
      } else if (data.type === "typing_start" || data.type === "typing_stop") {
        if (data.type === "typing_start") {
          await this.touchActivity(false, senderId);
        }
        const payload = JSON.stringify({
          type: data.type,
          senderId,
        });
        const activeSockets = this.ctx.getWebSockets();
        for (const socket of activeSockets) {
          if (socket.readyState !== 1) continue;
          const targetTags = this.ctx.getTags(socket);
          const targetAttachment = socket.deserializeAttachment() as SocketAttachment | null;
          const targetSocketId = targetTags[1] || targetAttachment?.socketId;

          const isSameUserSocket =
            targetAttachment?.userId === senderId ||
            socket === ws ||
            (currentSocketId && targetSocketId && targetSocketId === currentSocketId);

          if (!isSameUserSocket) {
            try {
              socket.send(payload);
            } catch (e) {
              console.error("Typing forwarding error:", e);
            }
          }
        }
      } else if (data.type === "skip") {
        await this.handleSkip(ws, senderId, "skip");
      } else if (data.type === "leave") {
        await this.handleSkip(ws, senderId, "leave");
      } else if (data.type === "client_background") {
        matchCtx.backgroundedUsers = { ...(matchCtx.backgroundedUsers || {}), [senderId]: true };
        this.matchContext = matchCtx;
        await this.ctx.storage.put("matchContext", matchCtx);
        await this.clearUserGrace(senderId);
        await this.syncRoomAlarm();
        this.notifyPartnerStatus(senderId, "away", undefined, ws);
      } else if (data.type === "client_foreground") {
        const now = Date.now();
        matchCtx.backgroundedUsers = { ...(matchCtx.backgroundedUsers || {}), [senderId]: false };
        matchCtx.userLastSeen = { ...(matchCtx.userLastSeen || {}), [senderId]: now };
        this.matchContext = matchCtx;
        await this.ctx.storage.put("matchContext", matchCtx);
        await this.clearUserGrace(senderId);
        await this.syncRoomAlarm();
        this.notifyPartnerStatus(senderId, "online", undefined, ws);
      } else if (data.type === "client_unload") {
        const hasOther = this.hasOpenSocketForUser(senderId, ws);
        try {
          ws.serializeAttachment(null);
          ws.close(1000, "Tab closed");
        } catch {}
        if (!hasOther) {
          await this.startUserDisconnectGrace(senderId, undefined, ws);
        }
      }
    } catch (err) {
      console.error("MatchRoom WS error:", err);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    // If attachment was explicitly cleared (e.g. replaced by newer connection or cleanly ended), ignore
    if (!attachment || !attachment.userId) {
      return;
    }

    const userId = attachment.userId;
    try {
      ws.serializeAttachment(null);
    } catch {}

    const matchCtx = await this.getMatchContext();
    if (!matchCtx || matchCtx.endedAt !== null) {
      return;
    }

    if (this.hasOpenSocketForUser(userId, ws)) {
      return;
    }

    // Users keeping the browser open in Recents stay connected without starting the 12s countdown
    if (matchCtx.backgroundedUsers?.[userId]) {
      this.notifyPartnerStatus(userId, "away", undefined, ws);
      return;
    }

    // Sudden foreground drop / browser closed without unload beacon -> start 12s disconnect countdown
    await this.startUserDisconnectGrace(userId, undefined, ws);
  }

  private async endSessionForInactivity() {
    const matchCtx = await this.getMatchContext();
    if (matchCtx && !matchCtx.endedAt) {
      matchCtx.endedAt = Date.now();
      matchCtx.endReason = "inactivity";
      this.matchContext = matchCtx;
      try {
        await this.ctx.storage.put("matchContext", matchCtx);
      } catch {}
    }

    await this.syncRoomAlarm({});
    await this.setPendingMessages([]);
    await this.ctx.storage.delete("recentAcks");
    await this.ctx.storage.delete("roomHistory");

    this.broadcast({
      type: "partner_skipped",
      reason: "inactivity",
      message: "Chat ended after 3 minutes of inactivity.",
    });

    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.serializeAttachment(null);
        socket.close(1000, "Inactivity timeout");
      } catch {}
    }
  }

  private async endSessionForDisconnect(disconnectedUserId: string) {
    const matchCtx = await this.getMatchContext();
    if (matchCtx && !matchCtx.endedAt) {
      matchCtx.endedAt = Date.now();
      matchCtx.endReason = "disconnect";
      this.matchContext = matchCtx;
      try {
        await this.ctx.storage.put("matchContext", matchCtx);
      } catch {}
    }

    await this.syncRoomAlarm({});
    await this.setPendingMessages([]);
    await this.ctx.storage.delete("recentAcks");
    await this.ctx.storage.delete("roomHistory");

    const payload = JSON.stringify({
      type: "partner_skipped",
      reason: "disconnect",
      message: "Your partner disconnected.",
    });

    const activeSockets = this.ctx.getWebSockets();
    for (const socket of activeSockets) {
      const targetAttachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (targetAttachment?.userId === disconnectedUserId) {
        try {
          socket.serializeAttachment(null);
          socket.close(1000, "Disconnected");
        } catch {}
      } else {
        try {
          socket.send(payload);
        } catch (e) {
          console.error("Error notifying partner of disconnect:", e);
        }
      }
    }
  }

  private async handleSkip(sourceWs: WebSocket, initiatorId: string, reason: EndReason = "skip") {
    const matchCtx = await this.getMatchContext();
    if (matchCtx && !matchCtx.endedAt) {
      matchCtx.endedAt = Date.now();
      matchCtx.endReason = reason;
      this.matchContext = matchCtx;
      try {
        await this.ctx.storage.put("matchContext", matchCtx);
      } catch {}
    }

    await this.syncRoomAlarm({});
    await this.setPendingMessages([]);
    await this.ctx.storage.delete("recentAcks");
    await this.ctx.storage.delete("roomHistory");

    let defaultMsg = "Your partner skipped the chat.";
    if (reason === "leave") {
      defaultMsg = "Your partner left the conversation.";
    } else if (reason === "disconnect") {
      defaultMsg = "Your partner disconnected.";
    }

    const payload = JSON.stringify({
      type: "partner_skipped",
      reason,
      message: defaultMsg,
    });

    // Notify other connected sockets
    const sourceAttachment = sourceWs.deserializeAttachment() as SocketAttachment | null;
    const sourceSocketId = sourceAttachment?.socketId;
    const activeSockets = this.ctx.getWebSockets();
    for (const socket of activeSockets) {
      const targetAttachment = socket.deserializeAttachment() as SocketAttachment | null;
      const isSource = sourceSocketId
        ? targetAttachment?.socketId === sourceSocketId
        : socket === sourceWs;

      if (!isSource) {
        try {
          socket.send(payload);
        } catch (e) {
          console.error("Error notifying skipped partner:", e);
        }
      }
    }
  }

  private broadcast(payload: any) {
    const msg = JSON.stringify(payload);
    const activeSockets = this.ctx.getWebSockets();
    for (const socket of activeSockets) {
      try {
        socket.send(msg);
      } catch (e) {
        console.error("Broadcast error:", e);
      }
    }
  }

  private checkRateLimit(userId: string): boolean {
    const now = Date.now();
    let bucket = this.rateLimits.get(userId);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.rateLimits.set(userId, bucket);
    }

    // Keep timestamps in the last 5000ms
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < 5000);

    if (bucket.timestamps.length >= 10) {
      return false;
    }

    bucket.timestamps.push(now);
    return true;
  }
}
