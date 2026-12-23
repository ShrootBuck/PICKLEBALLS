import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { DomainError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";
import { requirePersonalAccount } from "@/lib/review-peer";

export const groupInvitePrefix = "group_";
export const groupClaimPrefix = "group:";
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function encryptionKey() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not configured");
  return `${secret}:circle-invite-links`;
}

export async function createGroupInvite(circleId: string, days: number) {
  const token = `${groupInvitePrefix}${randomBytes(32).toString("base64url")}`;
  return getPrisma().circleInviteLink.create({
    data: {
      circleId,
      tokenHash: hash(token),
      encryptedToken: await symmetricEncrypt({
        key: encryptionKey(),
        data: token,
      }),
      expiresAt: new Date(Date.now() + days * 86_400_000),
    },
  });
}

export async function groupInviteView(
  link: {
    id: string;
    encryptedToken: string;
    expiresAt: Date;
    revokedAt: Date | null;
    joinCount: number;
  },
  origin: string,
  timeZone: string,
) {
  const active = !link.revokedAt && link.expiresAt > new Date();
  let url: string | null = null;
  if (active) {
    // After secret rotation, retain revocation controls for old links even
    // though their encrypted copy can no longer be recovered.
    try {
      const token = await symmetricDecrypt({
        key: encryptionKey(),
        data: link.encryptedToken,
      });
      url = new URL(`/join/${token}`, origin).toString();
    } catch {
      /* The owner can revoke this link and create a new one. */
    }
  }
  return {
    id: link.id,
    url,
    expiresAt: link.expiresAt.toISOString(),
    expiresLabel: new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(link.expiresAt),
    revokedAt: link.revokedAt?.toISOString() ?? null,
    joinCount: link.joinCount,
  };
}

export async function findGroupInvite(token: string) {
  if (!token.startsWith(groupInvitePrefix) || token.length > 200) return null;
  return getPrisma().circleInviteLink.findUnique({
    where: { tokenHash: hash(token) },
    include: {
      circle: {
        select: { name: true, _count: { select: { memberships: true } } },
      },
    },
  });
}

// OAuth state already binds this token to one sign-in. Reusable links do not
// take an exclusive reservation, so friends can sign in simultaneously.
export async function reserveGroupInvite(token: string, now: Date) {
  const link = await findGroupInvite(token);
  if (!link || link.revokedAt || link.expiresAt <= now) return null;
  return {
    inviteId: `${groupClaimPrefix}${link.id}`,
    circleId: link.circleId,
    claimNonce: token,
  };
}

export async function findGroupClaim(id: string, token: string, now: Date) {
  const link = await findGroupInvite(token);
  if (
    !link ||
    `${groupClaimPrefix}${link.id}` !== id ||
    link.revokedAt ||
    link.expiresAt <= now
  )
    return null;
  return { id, circleId: link.circleId, role: "MEMBER" as const };
}

export async function joinGroupInvite(
  token: string,
  userId: string,
  now = new Date(),
) {
  requirePersonalAccount(userId);
  return getPrisma().$transaction(async (tx) => {
    const link = await tx.circleInviteLink.findUnique({
      where: { tokenHash: hash(token) },
    });
    if (!link)
      throw new DomainError(
        "That invite is unavailable. Ask the owner for a new link.",
        404,
      );
    const existing = await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId: link.circleId } },
    });
    if (existing) return { circleId: link.circleId, alreadyMember: true };
    // This write locks the link until membership creation commits. Revocation
    // uses the same row, so it cannot race a stale authorization check.
    const locked = await tx.circleInviteLink.updateMany({
      where: { id: link.id, revokedAt: null, expiresAt: { gt: now } },
      data: { joinCount: { increment: 0 } },
    });
    if (!locked.count)
      throw new DomainError(
        "That invite has expired or was revoked. Ask the owner for a new link.",
        404,
      );
    const created = await tx.membership.createMany({
      data: [{ userId, circleId: link.circleId, role: "MEMBER" }],
      skipDuplicates: true,
    });
    if (created.count)
      await tx.circleInviteLink.update({
        where: { id: link.id },
        data: { joinCount: { increment: 1 } },
      });
    return { circleId: link.circleId, alreadyMember: created.count === 0 };
  });
}
