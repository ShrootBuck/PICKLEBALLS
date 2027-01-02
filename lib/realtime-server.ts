import "server-only";

import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { LiveRefresh } from "@/lib/live-refresh";
import { getPrisma } from "@/lib/prisma";
import { queueRealtimeEvent } from "@/lib/realtime-batch";
import {
  presenceChannel,
  presenceHeartbeatMs,
  presenceMessageSchema,
  RealtimePresence,
} from "@/lib/realtime-presence";
import { affects } from "@/lib/realtime-resources";
import {
  type RealtimeEnvelope,
  type RealtimeEvent,
  realtimeChannel,
  realtimeEnvelopeSchema,
} from "@/lib/realtime-types";

type Listener = (event: RealtimeEvent) => void;

// One dedicated LISTEN connection per web process, shared by all open sockets.
// Publishers (including the worker) use transactional Postgres notifications.
export class RealtimeHub {
  private listeners = new Map<string, Set<Listener>>();
  private client: Client | null = null;
  private connecting: Promise<void> | null = null;
  private ready = false;
  private pending = new Map<string, RealtimeEnvelope>();
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private queryQueue: Promise<unknown> = Promise.resolve();
  private presenceSweep: ReturnType<typeof setInterval> | undefined;
  private presence = new RealtimePresence(
    randomUUID(),
    (message) => {
      const client = this.client;
      if (!client || !this.ready) return;
      void this.query(client, "SELECT pg_notify($1, $2)", [
        presenceChannel,
        JSON.stringify(message),
      ]).catch(() => {
        // Also detected by the DB heartbeat; do not leave stale green dots.
        if (this.client === client) this.broadcast({ type: "reconnect" });
      });
    },
    () => this.refreshPresence(),
  );

  private presenceRevision = 0;
  private presenceQueue = new LiveRefresh(
    async () => {
      const revision = this.presenceRevision;
      const viewers = [...this.listeners.keys()];
      const snapshot = this.presence.snapshot();
      const visible = [...snapshot.onlineUserIds, ...snapshot.idleUserIds];
      // Resolve the active audience in one database read per burst, even
      // when a group of phones reconnects together after a deployment.
      const allowed = new Map(viewers.map((id) => [id, new Set([id])]));
      if (visible.length && viewers.length) {
        const pairs = await getPrisma().$queryRaw<
          { viewer: string; peer: string }[]
        >`
          SELECT DISTINCT a."userId" AS viewer, b."userId" AS peer
          FROM "Membership" a JOIN "Membership" b USING ("circleId")
          WHERE a."userId" IN (${Prisma.join(viewers)})
            AND b."userId" IN (${Prisma.join(visible)})
            AND NOT EXISTS (
              SELECT 1 FROM "UserBlock"
              WHERE ("blockerId" = a."userId" AND "blockedId" = b."userId")
                 OR ("blockerId" = b."userId" AND "blockedId" = a."userId")
            )
        `;
        for (const { viewer, peer } of pairs) allowed.get(viewer)?.add(peer);
      }
      if (!this.ready || revision !== this.presenceRevision) return;
      for (const [viewer, peers] of allowed) {
        const event: RealtimeEvent = {
          type: "presence",
          onlineUserIds: snapshot.onlineUserIds.filter((id) => peers.has(id)),
          idleUserIds: snapshot.idleUserIds.filter((id) => peers.has(id)),
        };
        for (const listener of [...(this.listeners.get(viewer) ?? [])])
          listener(event);
      }
    },
    () => this.ready && this.listeners.size > 0,
  );

  private refreshPresence() {
    this.presenceRevision++;
    this.presenceQueue.request();
  }

  trackPresence(userId: string) {
    return this.presence.join(userId);
  }

  subscribe(userId: string, listener: Listener) {
    const listeners = this.listeners.get(userId) ?? new Set<Listener>();
    if (listeners.size >= 12)
      throw new DomainError(
        "Too many live connections. Close an unused tab.",
        429,
      );
    listeners.add(listener);
    this.listeners.set(userId, listeners);
    if (this.ready) {
      listener({ type: "ready" });
      this.refreshPresence();
    } else void this.connect();
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(userId);
    };
  }

  // pg clients execute one query at a time. Serialize lease notifications with
  // the listener heartbeat, preserving rapid online/idle/leave ordering too.
  private query(client: Client, sql: string, values?: string[]) {
    const result = this.queryQueue.then(() => {
      if (this.client === client) return client.query(sql, values);
    });
    this.queryQueue = result.catch(() => {});
    return result;
  }

  private async connect() {
    if (this.connecting) return this.connecting;
    const client = new Client({
      connectionString:
        process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL,
      application_name: "pickleballs-realtime",
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });
    this.client = client;
    const disconnected = () => {
      if (this.client !== client) return;
      this.client = null;
      this.ready = false;
      this.connecting = null;
      clearTimeout(this.flushTimer);
      clearInterval(this.heartbeat);
      clearInterval(this.presenceSweep);
      this.flushTimer = undefined;
      this.pending.clear();
      // Reopening the socket rechecks auth and refreshes snapshots. NOTIFY
      // is deliberately not an event log; missed changes are read from the DB.
      this.broadcast({ type: "reconnect" });
      void client.end().catch(() => {});
    };
    client.on("error", disconnected);
    client.on("end", disconnected);
    client.on("notification", ({ channel, payload }) => {
      if (this.client !== client || !payload) return;
      try {
        if (channel === presenceChannel) {
          const parsed = presenceMessageSchema.safeParse(JSON.parse(payload));
          // Local changes are already applied before publishing.
          if (parsed.success && parsed.data.instance !== this.presence.instance)
            this.presence.receive(parsed.data);
          return;
        }
        if (channel !== realtimeChannel) return;
        const parsed = realtimeEnvelopeSchema.safeParse(JSON.parse(payload));
        if (!parsed.success) return;
        const envelope = parsed.data;
        if (envelope.event.type === "session") {
          void this.deliver(envelope).catch(disconnected);
          return;
        }
        // Collapse transaction fan-out and worker progress bursts, without
        // dropping a second change that arrives while an audience lookup runs.
        queueRealtimeEvent(this.pending, envelope);
        if (!this.flushTimer) {
          this.flushTimer = setTimeout(() => {
            this.flushTimer = undefined;
            const batch = [...this.pending.values()];
            this.pending.clear();
            void Promise.all(batch.map((event) => this.deliver(event))).catch(
              disconnected,
            );
          }, 40);
        }
      } catch {
        // Ignore malformed notifications; no untrusted payload reaches clients.
      }
    });
    this.connecting = (async () => {
      try {
        await client.connect();
        await this.query(client, `LISTEN ${realtimeChannel}`);
        await this.query(client, `LISTEN ${presenceChannel}`);
        if (this.client !== client) return;
        this.ready = true;
        // Browser heartbeats alone cannot detect a half-open DB socket.
        this.heartbeat = setInterval(() => {
          void this.query(client, "SELECT 1").catch(disconnected);
          this.presence.heartbeat();
        }, presenceHeartbeatMs);
        this.presenceSweep = setInterval(() => this.presence.sweep(), 1000);
        this.broadcast({ type: "ready" });
        this.presence.sync();
        this.refreshPresence();
      } catch {
        console.warn(
          "Realtime database listener disconnected; clients will reconnect.",
        );
        disconnected();
      } finally {
        if (this.client === client) this.connecting = null;
      }
    })();
    return this.connecting;
  }

  private broadcast(event: RealtimeEvent) {
    for (const listeners of [...this.listeners.values()])
      for (const listener of [...listeners]) listener(event);
  }

  private async deliver(envelope: RealtimeEnvelope) {
    if (affects(envelope.event, "circles", "profile")) this.refreshPresence();
    if (envelope.scope === "global") {
      this.broadcast(envelope.event);
      return;
    }
    if (envelope.scope === "user") {
      for (const listener of [...(this.listeners.get(envelope.id) ?? [])])
        listener(envelope.event);
      return;
    }
    if (!this.listeners.size) return;
    // Check current membership for every batch, never trust a connection-time
    // snapshot after someone leaves or is removed from a circle.
    const client = this.client;
    const members = await getPrisma().membership.findMany({
      where: {
        circleId: envelope.id,
        userId: { in: [...this.listeners.keys()] },
      },
      select: { userId: true },
    });
    // A disconnected listener might finish this lookup after the next
    // generation of sockets has already caught up.
    if (!this.ready || this.client !== client) return;
    for (const { userId } of members)
      for (const listener of [...(this.listeners.get(userId) ?? [])])
        listener(
          envelope.event.type === "refresh"
            ? { ...envelope.event, circleId: envelope.id }
            : envelope.event,
        );
  }

  async close() {
    this.presenceQueue.dispose();
    const client = this.client;
    this.client = null;
    this.ready = false;
    this.connecting = null;
    clearTimeout(this.flushTimer);
    clearInterval(this.heartbeat);
    clearInterval(this.presenceSweep);
    this.flushTimer = undefined;
    this.pending.clear();
    this.broadcast({ type: "reconnect" });
    if (client) await client.end().catch(() => {});
  }
}

const globals = globalThis as typeof globalThis & {
  pickleBallsRealtime?: RealtimeHub;
};
export function getRealtimeHub() {
  globals.pickleBallsRealtime ??= new RealtimeHub();
  return globals.pickleBallsRealtime;
}
