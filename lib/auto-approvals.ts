import "server-only";

import { serializable } from "@/lib/transaction";

export const autoApprovalDelayMs = 7 * 24 * 60 * 60 * 1000;

// Bounded transactions let the worker drain a backlog without holding long locks.
// Serializable retries recheck challenges, replacements, and human approvals.
export async function autoApprovePendingPosts(now = new Date()) {
  const cutoff = new Date(now.getTime() - autoApprovalDelayMs);
  let total = 0;
  for (;;) {
    const count = await serializable(async (tx) => {
      const proofs = await tx.taskProof.findMany({
        where: {
          reviewStatus: "PENDING",
          replacedById: null,
          isLate: false,
          submittedAt: { lte: cutoff },
          commitment: { status: "AWAITING_REVIEW" },
          reviews: { none: { decision: "CHALLENGED" } },
        },
        select: { id: true, commitmentId: true, circleId: true },
        take: 100,
        orderBy: { id: "asc" },
      });
      const posts = await tx.postApprovalState.findMany({
        where: {
          approved: false,
          challenged: false,
          reviewStartedAt: { lte: cutoff },
          OR: [
            { streakEventId: null },
            { streakEvent: { streak: { visibility: "CIRCLE" } } },
          ],
        },
        select: { id: true },
        take: 100,
        orderBy: { id: "asc" },
      });
      if (proofs.length) {
        await tx.taskProof.updateMany({
          where: { id: { in: proofs.map((proof) => proof.id) } },
          data: { reviewStatus: "APPROVED", autoApprovedAt: now },
        });
        await tx.commitment.updateMany({
          where: { id: { in: proofs.map((proof) => proof.commitmentId) } },
          data: { status: "VERIFIED" },
        });
      }
      if (posts.length)
        await tx.postApprovalState.updateMany({
          where: { id: { in: posts.map((post) => post.id) } },
          data: { approved: true, autoApprovedAt: now },
        });
      return proofs.length + posts.length;
    });
    total += count;
    if (!count) return { approved: total };
  }
}
