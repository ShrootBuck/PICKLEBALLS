import { z } from "zod";

export const presenceChannel = "pickleballs_presence";
export const presenceHeartbeatMs = 20_000;
export const presenceLeaseMs = 65_000;
export const presenceGraceMs = 10_000;
export type ConnectedPresence = "online" | "idle";
export type PresenceSnapshot = {
  onlineUserIds: string[];
  idleUserIds: string[];
};

const instance = z.string().uuid();
export const presenceMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sync"), instance }),
  z.object({
    type: z.literal("lease"),
    instance,
    userId: z.string().min(1).max(200),
    status: z.enum(["online", "idle", "offline"]),
  }),
]);
export type PresenceMessage = z.infer<typeof presenceMessageSchema>;
type Lease = { status: ConnectedPresence; expiresAt: number };

/** Ephemeral leases, shared over LISTEN/NOTIFY, never stored as activity history. */
export class RealtimePresence {
  private local = new Map<string, Map<symbol, ConnectedPresence>>();
  private leases = new Map<string, Map<string, Lease>>();
  private lastSnapshot = "";

  constructor(
    readonly instance: string,
    private publish: (message: PresenceMessage) => void,
    private changed: () => void,
    private now: () => number = Date.now,
  ) {}

  join(userId: string) {
    const connections =
      this.local.get(userId) ?? new Map<symbol, ConnectedPresence>();
    const token = Symbol();
    connections.set(token, "online");
    this.local.set(userId, connections);
    this.announce(userId);
    return {
      setStatus: (status: ConnectedPresence) => {
        if (!connections.has(token) || connections.get(token) === status)
          return;
        connections.set(token, status);
        this.announce(userId);
      },
      leave: () => {
        if (!connections.delete(token)) return;
        if (!connections.size) this.local.delete(userId);
        this.announce(userId);
      },
    };
  }

  receive(message: PresenceMessage) {
    if (message.type === "sync") {
      if (message.instance !== this.instance) this.heartbeat();
      return;
    }
    const users = this.leases.get(message.instance) ?? new Map<string, Lease>();
    if (message.status !== "offline")
      users.set(message.userId, {
        status: message.status,
        expiresAt: this.now() + presenceLeaseMs,
      });
    else {
      const lease = users.get(message.userId);
      if (lease)
        lease.expiresAt = Math.min(
          lease.expiresAt,
          this.now() + presenceGraceMs,
        );
    }
    if (users.size) this.leases.set(message.instance, users);
    this.sweep();
  }

  private announce(userId: string) {
    const connections = this.local.get(userId);
    const status = !connections?.size
      ? "offline"
      : [...connections.values()].includes("online")
        ? "online"
        : "idle";
    const message: PresenceMessage = {
      type: "lease",
      instance: this.instance,
      userId,
      status,
    };
    this.receive(message);
    this.publish(message);
  }

  heartbeat() {
    // One small notification per user stays below Postgres's 8 KB payload cap.
    for (const userId of this.local.keys()) this.announce(userId);
    this.sweep();
  }

  sync() {
    this.heartbeat();
    this.publish({ type: "sync", instance: this.instance });
  }

  snapshot(): PresenceSnapshot {
    const online = new Set<string>();
    const idle = new Set<string>();
    for (const leases of this.leases.values())
      for (const [userId, lease] of leases)
        if (lease.expiresAt > this.now())
          (lease.status === "online" ? online : idle).add(userId);
    return {
      onlineUserIds: [...online].sort(),
      idleUserIds: [...idle].filter((id) => !online.has(id)).sort(),
    };
  }

  sweep() {
    for (const [instance, users] of this.leases) {
      for (const [userId, lease] of users)
        if (lease.expiresAt <= this.now()) users.delete(userId);
      if (!users.size) this.leases.delete(instance);
    }
    const snapshot = JSON.stringify(this.snapshot());
    if (snapshot === this.lastSnapshot) return;
    this.lastSnapshot = snapshot;
    this.changed();
  }
}
