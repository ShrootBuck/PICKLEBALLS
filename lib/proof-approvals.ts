import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  agedProofTarget,
  proofApprovalProgress,
  requiredApprovalsForCircle,
} from "@/lib/task-policy";
import { serializable } from "@/lib/transaction";

// Run inside the membership mutation so reviews and departures cannot race.
// Persist decreases: later growth must never raise an existing task's target.
export async function reconcileProofApprovalsInTransaction(
  tx: Prisma.TransactionClient,
  circleId: string,
  now = new Date(),
) {
  const members = await tx.membership.findMany({
    where: { circleId },
    select: { userId: true },
  });
  const needed = requiredApprovalsForCircle(members.length);
  const unsettled = {
    circleId,
    status: { in: ["OPEN", "RENEGOTIATED", "AWAITING_REVIEW"] },
  } satisfies Prisma.CommitmentWhereInput;
  await tx.commitment.updateMany({
    where: {
      ...unsettled,
      OR: [{ requiredApprovals: null }, { requiredApprovals: { gt: needed } }],
    },
    data: { requiredApprovals: needed },
  });
  const proofs = await tx.taskProof.findMany({
    where: {
      circleId,
      reviewStatus: "PENDING",
      replacedById: null,
      isLate: false,
      commitment: { ...unsettled, proofSubmittedAt: { not: null } },
      reviews: { none: { decision: "CHALLENGED" } },
    },
    include: { commitment: true, reviews: true },
  });
  const memberIds = members.map((member) => member.userId);
  let verified = 0;
  for (const proof of proofs) {
    const progress = proofApprovalProgress(
      proof.ownerId,
      memberIds,
      proof.reviews,
      agedProofTarget(
        proof.commitment.requiredApprovals ?? needed,
        proof.submittedAt,
        now,
      ),
    );
    if (progress.approvalCount < progress.requiredApprovals) continue;
    await tx.taskProof.update({
      where: { id: proof.id },
      data: {
        reviewStatus: "APPROVED",
        ...(progress.approvalCount <
          (proof.commitment.requiredApprovals ?? needed) && {
          autoApprovedAt: now,
        }),
      },
    });
    await tx.commitment.update({
      where: { id: proof.commitmentId },
      data: {
        status: "VERIFIED",
        requiredApprovals: progress.requiredApprovals,
      },
    });
    await tx.activityEvent.create({
      data: {
        circleId,
        actorId: proof.ownerId,
        kind: "PROOF_APPROVED",
        entityId: proof.id,
        summary: `verified proof for “${proof.commitment.title}” after recalculating approvals (${progress.approvalCount}/${progress.requiredApprovals})`,
      },
    });
    verified++;
  }
  return { verified };
}

export function reconcileProofApprovals(circleId: string, now = new Date()) {
  return serializable((tx) =>
    reconcileProofApprovalsInTransaction(tx, circleId, now),
  );
}
