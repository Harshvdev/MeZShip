import { DurableObject } from "cloudflare:workers";
import type { Env, WaitingUser } from "../types";
import { haversineDistanceMeters } from "../lib/geo";
import { getSupabaseAdmin } from "../lib/supabase";

interface QueueEntry {
  ws: WebSocket;
  user: WaitingUser;
}

// Automatically time out matchmaking searches after 2 minutes so abandoned queues expire cleanly
const SEARCH_TIMEOUT_MS = 120_000;
const PRESENCE_TTL_MS = 20_000;
const SEARCH_TIMEOUT_MESSAGE =
  "No nearby match found within 2 minutes. Try widening your radius or searching again.";

export class CampusMatcherDO extends DurableObject<Env> {
  private presence: Map<string, Map<string, number>> = new Map(); // userId -> (clientId -> lastSeen)
  private blockPairs: Set<string> = new Set(); // in-memory active blocks & session report exclusions ("blocker:blocked")
  private persistentBlocks: Set<string> = new Set(); // persistent blocks stored in DO storage
  private matchHistory: Map<string, Map<string, number>> = new Map(); // userId -> (partnerId -> timestamp)
  private pendingMatches: Map<string, { matchId: string; payload: string; expiresAt: number }> = new Map();
  private queueStartTimes: Map<string, number> = new Map(); // server-clock queue start time per user
  private blockSyncedAt: Map<string, number> = new Map();
  private matchingChain: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    // Hydrate persistent blocks from Durable Object SQLite storage
    this.ctx.blockConcurrencyWhile(async () => {
      try {
        const saved = (await this.ctx.storage.get<string[]>("persisted_blocks")) || [];
        for (const pair of saved) {
          this.persistentBlocks.add(pair);
          this.blockPairs.add(pair);
        }
      } catch (e) {
        console.error("Failed to load persisted blocks in CampusMatcherDO:", e);
      }
    });
  }

  private cleanPresence() {
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    for (const [userId, clients] of this.presence.entries()) {
      for (const [cid, ts] of clients.entries()) {
        if (ts < cutoff) {
          clients.delete(cid);
        }
      }
      if (clients.size === 0) {
        this.presence.delete(userId);
      }
    }
  }

  private markUserPresence(userId: string, clientId = "default") {
    if (!userId) return;
    let clients = this.presence.get(userId);
    if (!clients) {
      clients = new Map();
      this.presence.set(userId, clients);
    }
    clients.set(clientId || "default", Date.now());
  }

  private removeUserPresence(userId: string, clientId?: string) {
    if (!userId) return;
    if (!clientId) {
      this.presence.delete(userId);
      return;
    }
    const clients = this.presence.get(userId);
    if (!clients) return;
    clients.delete(clientId);
    if (clients.size === 0) {
      this.presence.delete(userId);
    }
  }

  private getTotalOnlineCount(waitingEntries: QueueEntry[]): number {
    this.cleanPresence();
    const activeIds = new Set<string>(this.presence.keys());
    for (const entry of waitingEntries) {
      if (entry.user?.userId) {
        activeIds.add(entry.user.userId);
      }
    }
    return activeIds.size;
  }

  private getLastMatchedTime(userA: string, userB: string): number | null {
    const histA = this.matchHistory.get(userA);
    if (histA && histA.has(userB)) {
      return histA.get(userB)!;
    }
    const histB = this.matchHistory.get(userB);
    if (histB && histB.has(userA)) {
      return histB.get(userA)!;
    }
    return null;
  }

  private recordMatch(userA: string, userB: string) {
    const now = Date.now();
    if (!this.matchHistory.has(userA)) this.matchHistory.set(userA, new Map());
    if (!this.matchHistory.has(userB)) this.matchHistory.set(userB, new Map());
    this.matchHistory.get(userA)!.set(userB, now);
    this.matchHistory.get(userB)!.set(userA, now);

    // Prune history older than 24h
    const cutoff = now - 86400000;
    for (const [uid, partners] of this.matchHistory.entries()) {
      for (const [pid, ts] of partners.entries()) {
        if (ts < cutoff) partners.delete(pid);
      }
      if (partners.size === 0) this.matchHistory.delete(uid);
    }
  }

  /**
   * Sync persistent blocks involving a specific user from Postgres via Supabase HTTPS.
   * Cached per user for 60s and capped at 400ms wait so DB latency never stalls matching.
   */
  private async syncUserBlocksFromDb(userId: string): Promise<void> {
    const now = Date.now();
    const lastSync = this.blockSyncedAt.get(userId) || 0;
    if (now - lastSync < 60_000) {
      return;
    }
    this.blockSyncedAt.set(userId, now);

    try {
      const supabase = getSupabaseAdmin(this.env);
      if (!supabase) return;

      const syncTask = (async () => {
        const { data: blocks, error } = await supabase
          .from("user_blocks")
          .select("blocker_user_id, blocked_user_id")
          .or(`blocker_user_id.eq.${userId},blocked_user_id.eq.${userId}`);

        if (error || !blocks) return;

        let changed = false;
        for (const b of blocks) {
          const key = `${b.blocker_user_id}:${b.blocked_user_id}`;
          if (!this.persistentBlocks.has(key)) {
            this.persistentBlocks.add(key);
            this.blockPairs.add(key);
            changed = true;
          }
        }

        if (changed) {
          await this.ctx.storage.put("persisted_blocks", Array.from(this.persistentBlocks));
        }
      })();

      this.ctx.waitUntil(syncTask.catch((e) => console.error("Background block sync error:", e)));
      await Promise.race([
        syncTask,
        new Promise<void>((resolve) => setTimeout(resolve, 120)),
      ]);
    } catch (e) {
      console.error("Error syncing user blocks from DB:", e);
    }
  }

  /**
   * Retrieves active waiting users from WebSockets across DO hibernations,
   * strictly deduplicating by userId to prevent a single user from existing multiple times in queue.
   */
  private getWaitingEntries(): QueueEntry[] {
    const sockets = this.ctx.getWebSockets();
    const entryMap = new Map<string, QueueEntry>();
    for (const ws of sockets) {
      try {
        // Ignore sockets that are closing, closed, or not yet open
        if (ws.readyState !== 1 /* WebSocket.OPEN */) {
          try {
            ws.serializeAttachment(null);
          } catch {}
          continue;
        }

        const user = ws.deserializeAttachment() as WaitingUser | null;
        if (user && user.userId) {
          const existing = entryMap.get(user.userId);
          if (!existing) {
            entryMap.set(user.userId, { ws, user });
          } else {
            // Keep the newer connection and close/detach the stale one
            if (user.queuedAt >= existing.user.queuedAt) {
              try {
                existing.ws.serializeAttachment(null);
                existing.ws.close(1000, "Replaced by newer queue connection");
              } catch {}
              entryMap.set(user.userId, { ws, user });
            } else {
              try {
                ws.serializeAttachment(null);
                ws.close(1000, "Replaced by newer queue connection");
              } catch {}
            }
          }
        }
      } catch {}
    }
    return Array.from(entryMap.values());
  }

  private async syncQueueAlarm(): Promise<void> {
    try {
      const waitingEntries = this.getWaitingEntries();
      if (waitingEntries.length === 0) {
        await this.ctx.storage.deleteAlarm();
        return;
      }
      const earliestQueuedAt = Math.min(...waitingEntries.map((e) => e.user.queuedAt));
      await this.ctx.storage.setAlarm(earliestQueuedAt + SEARCH_TIMEOUT_MS);
    } catch (err) {
      console.error("syncQueueAlarm error:", err);
    }
  }

  async alarm() {
    const now = Date.now();
    const waitingEntries = this.getWaitingEntries();
    for (const entry of waitingEntries) {
      if (now - entry.user.queuedAt >= SEARCH_TIMEOUT_MS) {
        this.queueStartTimes.delete(entry.user.userId);
        try {
          entry.ws.serializeAttachment(null);
          if (entry.ws.readyState === 1) {
            entry.ws.send(
              JSON.stringify({
                type: "search_timeout",
                message: SEARCH_TIMEOUT_MESSAGE,
              })
            );
          }
          entry.ws.close(1000, "Search timeout");
        } catch {}
      }
    }
    for (const [uid, ts] of this.queueStartTimes.entries()) {
      if (now - ts >= SEARCH_TIMEOUT_MS * 2) {
        this.queueStartTimes.delete(uid);
      }
    }
    await this.syncQueueAlarm();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Handle WebSocket upgrade for matchmaking queue
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      const userId = url.searchParams.get("userId") || "";
      const displayName = url.searchParams.get("displayName") || "Anonymous";
      const parsedLat = parseFloat(url.searchParams.get("lat") || "0");
      const parsedLng = parseFloat(url.searchParams.get("lng") || "0");
      const lat = Number.isFinite(parsedLat) ? parsedLat : 0;
      const lng = Number.isFinite(parsedLng) ? parsedLng : 0;
      const parsedRadius = parseFloat(url.searchParams.get("radius") || "5000");
      const maxRadiusMeters = Number.isFinite(parsedRadius) && parsedRadius > 0 ? parsedRadius : 5000;
      const rawExclude = url.searchParams.get("excludeUserIds") || "";
      const excludeUserIds = rawExclude ? rawExclude.split(",").map((id) => id.trim()).filter(Boolean) : [];
      const isResumeQueue = url.searchParams.get("resumeQueue") === "1";

      if (!userId) {
        return new Response("Missing userId", { status: 400 });
      }

      const isValidCoords =
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180 &&
        (lat !== 0 || lng !== 0);

      if (!isValidCoords) {
        return new Response("Valid location coordinates required to join matchmaking", { status: 400 });
      }

      // Close and detach any existing queue WebSockets for this user to enforce 1 active socket per user
      // Preserve earliest server-recorded queuedAt across mobile background resume reconnects
      let previousQueuedAt: number | null = this.queueStartTimes.get(userId) ?? null;
      const existingSockets = this.ctx.getWebSockets(userId);
      for (const existingWs of existingSockets) {
        try {
          const prevAtt = existingWs.deserializeAttachment() as WaitingUser | null;
          if (prevAtt?.queuedAt && (!previousQueuedAt || prevAtt.queuedAt < previousQueuedAt)) {
            previousQueuedAt = prevAtt.queuedAt;
          }
          existingWs.serializeAttachment(null);
          existingWs.close(4001, "Replaced by newer queue connection");
        } catch {}
      }

      const now = Date.now();
      const queuedAt =
        isResumeQueue && previousQueuedAt && previousQueuedAt <= now ? previousQueuedAt : now;
      this.queueStartTimes.set(userId, queuedAt);

      const waitingUser: WaitingUser = {
        userId,
        displayName,
        lat,
        lng,
        maxRadiusMeters,
        queuedAt,
        excludeUserIds,
      };

      // Hibernation-safe attachment and acceptance
      server.serializeAttachment(waitingUser);
      this.ctx.acceptWebSocket(server, [userId]);

      const clientId = url.searchParams.get("clientId") || "queue";
      this.markUserPresence(userId, clientId);

      const waitingEntries = this.getWaitingEntries();
      const totalOnline = this.getTotalOnlineCount(waitingEntries);
      const otherOnline = Math.max(0, totalOnline - 1);

      // Deliver queue welcome and attempt matching on the next microtask after 101 handshake completes
      queueMicrotask(async () => {
        try {
          // Check if user already has an active match (e.g. recovered from background or opened on 2nd device)
          const pending = this.pendingMatches.get(userId);
          if (pending) {
            if (pending.expiresAt > Date.now()) {
              try {
                const roomId = this.env.MATCH_ROOM.idFromName(pending.matchId);
                const room = this.env.MATCH_ROOM.get(roomId);
                const statusRes = await room.fetch(new Request("https://internal/status"));
                if (statusRes.ok) {
                  const statusData = (await statusRes.json()) as { active?: boolean };
                  if (statusData.active && server.readyState === 1) {
                    server.serializeAttachment(null);
                    server.send(pending.payload);
                    return;
                  }
                }
              } catch {}
            }
            this.pendingMatches.delete(userId);
          }

          if (Date.now() - waitingUser.queuedAt >= SEARCH_TIMEOUT_MS) {
            this.queueStartTimes.delete(userId);
            try {
              server.serializeAttachment(null);
              if (server.readyState === 1) {
                server.send(
                  JSON.stringify({
                    type: "search_timeout",
                    message: SEARCH_TIMEOUT_MESSAGE,
                  })
                );
              }
              server.close(1000, "Search timeout");
            } catch {}
            return;
          }

          server.send(
            JSON.stringify({
              type: "queue_joined",
              message: "Searching for a compatible nearby match...",
              queuedAt: waitingUser.queuedAt,
              queueCount: Math.max(0, waitingEntries.length - 1),
              onlineCount: otherOnline,
            })
          );
          await this.syncUserBlocksFromDb(userId);
          // Verify socket is still active and waiting before matching (guard against concurrent match during await)
          const current = server.deserializeAttachment() as WaitingUser | null;
          if (current && current.userId === userId) {
            await this.tryMatch(userId);
          }
          this.ctx.waitUntil(this.syncQueueAlarm());
        } catch (e) {
          console.error("Match error in queueMicrotask:", e);
        }
      });

      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/stats" || url.pathname.endsWith("/stats")) {
      const waitingEntries = this.getWaitingEntries();
      return new Response(
        JSON.stringify({
          onlineCount: this.getTotalOnlineCount(waitingEntries),
          queueCount: waitingEntries.length,
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    if (url.pathname === "/heartbeat" || url.pathname.endsWith("/heartbeat")) {
      try {
        const body: { userId?: string; clientId?: string } = await request.json();
        if (body.userId) {
          this.markUserPresence(body.userId, body.clientId || "default");
        }
      } catch {}
      const waitingEntries = this.getWaitingEntries();
      return new Response(
        JSON.stringify({
          onlineCount: this.getTotalOnlineCount(waitingEntries),
          queueCount: waitingEntries.length,
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.pathname === "/leave_presence" && request.method === "POST") {
      try {
        const body: { userId?: string; clientId?: string } = await request.json();
        if (body.userId) {
          this.removeUserPresence(body.userId, body.clientId);
        }
      } catch {}
      const waitingEntries = this.getWaitingEntries();
      return new Response(
        JSON.stringify({
          onlineCount: this.getTotalOnlineCount(waitingEntries),
          queueCount: waitingEntries.length,
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.pathname === "/add_block" && request.method === "POST") {
      try {
        const { blocker, blocked } = (await request.json()) as { blocker: string; blocked: string };
        if (blocker && blocked) {
          const key = `${blocker}:${blocked}`;
          this.persistentBlocks.add(key);
          this.blockPairs.add(key);
          await this.ctx.storage.put("persisted_blocks", Array.from(this.persistentBlocks));
        }
        return new Response(JSON.stringify({ success: true }));
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500 });
      }
    }

    if (url.pathname === "/remove_block" && request.method === "POST") {
      try {
        const { blocker, blocked } = (await request.json()) as { blocker: string; blocked: string };
        if (blocker && blocked) {
          const key = `${blocker}:${blocked}`;
          this.persistentBlocks.delete(key);
          this.blockPairs.delete(key);
          await this.ctx.storage.put("persisted_blocks", Array.from(this.persistentBlocks));
        }
        return new Response(JSON.stringify({ success: true }));
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500 });
      }
    }

    if (url.pathname === "/add_report_exclusion" && request.method === "POST") {
      try {
        const { reporter, reported } = (await request.json()) as { reporter: string; reported: string };
        if (reporter && reported) {
          // Session-scoped exclusion in memory for this CampusMatcherDO instance
          this.blockPairs.add(`${reporter}:${reported}`);
          this.blockPairs.add(`${reported}:${reporter}`);
        }
        return new Response(JSON.stringify({ success: true }));
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500 });
      }
    }

    if (url.pathname === "/update_blocks" && request.method === "POST") {
      const blocks: Array<{ blocker: string; blocked: string }> = await request.json();
      for (const b of blocks) {
        if (b.blocker && b.blocked) {
          const key = `${b.blocker}:${b.blocked}`;
          this.persistentBlocks.add(key);
          this.blockPairs.add(key);
        }
      }
      await this.ctx.storage.put("persisted_blocks", Array.from(this.persistentBlocks));
      return new Response(JSON.stringify({ success: true }));
    }

    return new Response("CampusMatcherDO Active", { status: 200 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    try {
      const data = typeof message === "string" ? JSON.parse(message) : {};

      // Keepalive ping/pong handler
      if (data.type === "ping") {
        try {
          ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
        } catch {}
        return;
      }

      if (data.type === "leave_queue") {
        const current = ws.deserializeAttachment() as WaitingUser | null;
        if (current?.userId) {
          this.queueStartTimes.delete(current.userId);
        }
        try {
          ws.serializeAttachment(null);
          ws.send(JSON.stringify({ type: "queue_left" }));
          ws.close(1000, "Left queue");
        } catch {}
        this.ctx.waitUntil(this.syncQueueAlarm());
      } else if (data.type === "update_location") {
        const current = ws.deserializeAttachment() as WaitingUser | null;
        if (current) {
          const lat = typeof data.lat === "number" ? data.lat : parseFloat(data.lat);
          const lng = typeof data.lng === "number" ? data.lng : parseFloat(data.lng);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            current.lat = lat;
            current.lng = lng;
          }
          if (data.radius) {
            const radius = typeof data.radius === "number" ? data.radius : parseFloat(data.radius);
            if (Number.isFinite(radius) && radius > 0) {
              current.maxRadiusMeters = radius;
            }
          }
          ws.serializeAttachment(current);
          await this.tryMatch(current.userId);
        }
      }
    } catch (e) {
      console.error("Queue WS Message error:", e);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
    try {
      ws.serializeAttachment(null);
    } catch {}
    await this.syncQueueAlarm();
  }

  private isBlocked(userA: string, userB: string): boolean {
    return (
      this.blockPairs.has(`${userA}:${userB}`) ||
      this.blockPairs.has(`${userB}:${userA}`)
    );
  }

  private tryMatch(candidateId: string): Promise<void> {
    const run = this.matchingChain.then(() => this.tryMatchSerialized(candidateId));
    this.matchingChain = run.catch(() => {});
    return run;
  }

  private async tryMatchSerialized(candidateId: string) {
    const waitingEntries = this.getWaitingEntries();
    const candidateEntry = waitingEntries.find((e) => e.user.userId === candidateId);
    if (!candidateEntry) return;

    interface CandidateMatchOption {
      otherId: string;
      other: QueueEntry;
      distance: number;
      hasPreciseDistance: boolean;
      lastMatchedTime: number | null;
    }

    const eligibleMatches: CandidateMatchOption[] = [];

    const candLat = candidateEntry.user.lat;
    const candLng = candidateEntry.user.lng;
    const candHasCoords =
      typeof candLat === "number" &&
      typeof candLng === "number" &&
      Number.isFinite(candLat) &&
      Number.isFinite(candLng) &&
      (candLat !== 0 || candLng !== 0);

    for (const other of waitingEntries) {
      const otherId = other.user.userId;
      if (otherId === candidateId) continue;

      // 1. Check session-level exclusions and persistent blocking relationships
      if (
        (candidateEntry.user.excludeUserIds && candidateEntry.user.excludeUserIds.includes(otherId)) ||
        (other.user.excludeUserIds && other.user.excludeUserIds.includes(candidateId))
      ) {
        continue;
      }

      if (this.isBlocked(candidateId, otherId)) {
        continue;
      }

      const otherLat = other.user.lat;
      const otherLng = other.user.lng;
      const otherHasCoords =
        typeof otherLat === "number" &&
        typeof otherLng === "number" &&
        Number.isFinite(otherLat) &&
        Number.isFinite(otherLng) &&
        (otherLat !== 0 || otherLng !== 0);

      if (!candHasCoords || !otherHasCoords) {
        continue;
      }

      // 2. Proximity calculation (Haversine formula)
      const distance = haversineDistanceMeters(candLat, candLng, otherLat, otherLng);
      const hasPreciseDistance = true;

      const maxAllowedDistance = Math.min(
        candidateEntry.user.maxRadiusMeters || 5000,
        other.user.maxRadiusMeters || 5000
      );

      // Distance check: must be within max allowed distance (default 5 km)
      if (distance > maxAllowedDistance) {
        continue;
      }

      const lastMatchedTime = this.getLastMatchedTime(candidateId, otherId);

      eligibleMatches.push({
        otherId,
        other,
        distance,
        hasPreciseDistance,
        lastMatchedTime,
      });
    }

    if (eligibleMatches.length === 0) return;

    // Rank candidates by Circular Fair Matching:
    // 1. Unseen users (never matched in session: lastMatchedTime === null) come first.
    // 2. If all eligible users were matched, pick the one matched FURTHEST in the past (earliest lastMatchedTime).
    // 3. Tie-breaker: Closer peers when distance is known, then earlier queue arrival time.
    eligibleMatches.sort((a, b) => {
      if (a.lastMatchedTime === null && b.lastMatchedTime !== null) return -1;
      if (a.lastMatchedTime !== null && b.lastMatchedTime === null) return 1;

      if (a.lastMatchedTime === null && b.lastMatchedTime === null) {
        if (a.hasPreciseDistance && b.hasPreciseDistance) {
          const distDiff = a.distance - b.distance;
          if (Math.abs(distDiff) > 50) return distDiff;
        }
        return a.other.user.queuedAt - b.other.user.queuedAt;
      }

      const timeDiff = (a.lastMatchedTime || 0) - (b.lastMatchedTime || 0);
      if (timeDiff !== 0) return timeDiff;

      return a.other.user.queuedAt - b.other.user.queuedAt;
    });

    const best = eligibleMatches[0];

    // Re-verify that both candidate and target sockets are still open (readyState === 1)
    if (candidateEntry.ws.readyState !== 1 || best.other.ws.readyState !== 1) {
      return;
    }

    // MATCH FOUND!
    const matchId = `match_${crypto.randomUUID()}`;

    // Synchronously detach BOTH matched users BEFORE awaiting /init_match so no concurrent call can double-match
    const allSocketsA = this.ctx.getWebSockets(candidateId);
    for (const ws of allSocketsA) {
      try {
        ws.serializeAttachment(null);
        if (ws !== candidateEntry.ws) {
          ws.close(1000, "Matched on another connection");
        }
      } catch {}
    }

    const allSocketsB = this.ctx.getWebSockets(best.otherId);
    for (const ws of allSocketsB) {
      try {
        ws.serializeAttachment(null);
        if (ws !== best.other.ws) {
          ws.close(1000, "Matched on another connection");
        }
      } catch {}
    }

    this.queueStartTimes.delete(candidateId);
    this.queueStartTimes.delete(best.otherId);

    // Record interaction timestamp for circular tie-breaker memory
    this.recordMatch(candidateId, best.otherId);

    // Pre-initialize MatchRoomDO atomically with both participants before sending match_found
    try {
      const roomId = this.env.MATCH_ROOM.idFromName(matchId);
      const room = this.env.MATCH_ROOM.get(roomId);
      await room.fetch(
        new Request("https://internal/init_match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matchId,
            userA: candidateId,
            userB: best.otherId,
          }),
        })
      );
    } catch (err) {
      console.error("Failed to pre-initialize MatchRoomDO:", err);
    }

    this.ctx.waitUntil(this.syncQueueAlarm());

    const calculatedDistance = Math.round(best.distance);

    const matchPayloadA = JSON.stringify({
      type: "match_found",
      matchId,
      distanceMeters: calculatedDistance,
      hasPreciseDistance: best.hasPreciseDistance,
      partner: {
        userId: best.other.user.userId,
        displayName: best.other.user.displayName,
      },
    });

    const matchPayloadB = JSON.stringify({
      type: "match_found",
      matchId,
      distanceMeters: calculatedDistance,
      hasPreciseDistance: best.hasPreciseDistance,
      partner: {
        userId: candidateEntry.user.userId,
        displayName: candidateEntry.user.displayName,
      },
    });

    // Save short-lived recovery copy in case either browser's queue socket was suspended in Recents
    const pendingExpiry = Date.now() + 90_000;
    this.pendingMatches.set(candidateId, { matchId, payload: matchPayloadA, expiresAt: pendingExpiry });
    this.pendingMatches.set(best.otherId, { matchId, payload: matchPayloadB, expiresAt: pendingExpiry });
    for (const [uid, entry] of this.pendingMatches.entries()) {
      if (entry.expiresAt < Date.now()) {
        this.pendingMatches.delete(uid);
      }
    }

    const notify = () => {
      try {
        candidateEntry.ws.send(matchPayloadA);
      } catch (e) {
        console.error("Failed to notify candidate A:", e);
      }

      try {
        best.other.ws.send(matchPayloadB);
      } catch (e) {
        console.error("Failed to notify candidate B:", e);
      }
    };

    // Defer notification to microtask queue so WebSocket accept finishes cleanly
    queueMicrotask(notify);
  }
}
