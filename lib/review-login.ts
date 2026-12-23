import "server-only";
import {
  APIError,
  createAuthEndpoint,
  formCsrfMiddleware,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { getPrisma } from "@/lib/prisma";
import {
  isReviewMember,
  reviewIssuer,
  reviewMemberPrefix,
  reviewPeerPrefix,
} from "@/lib/review-peer";

function invalidLogin() {
  return new APIError("UNAUTHORIZED", {
    message: "Check your demo username and password.",
  });
}

// Only the operator can provision this provider. It has no signup, password
// reset, social fallback, or lookup by a personal account's email.
export const reviewLogin = {
  id: "app-review",
  endpoints: {
    signInReview: createAuthEndpoint(
      "/sign-in/review",
      {
        method: "POST",
        use: [formCsrfMiddleware],
        body: z.object({
          username: z.string().trim().toLowerCase().min(1).max(64),
          password: z.string().min(1).max(128),
        }),
      },
      async (ctx) => {
        const db = getPrisma();
        const { username, password } = ctx.body;
        const account = await db.account.findUnique({
          where: {
            issuer_accountId: { issuer: reviewIssuer, accountId: username },
          },
          select: { id: true, providerId: true, userId: true, password: true },
        });
        if (
          !account?.password ||
          account.providerId !== "app-review" ||
          !isReviewMember(account.userId)
        ) {
          await hashPassword(password);
          throw invalidLogin();
        }
        if (!(await verifyPassword({ hash: account.password, password })))
          throw invalidLogin();
        const id = account.userId.slice(reviewMemberPrefix.length);
        const member = await db.membership.findFirst({
          where: {
            userId: account.userId,
            role: "MEMBER",
            circleId: `app-review-circle-${id}`,
            circle: {
              memberships: {
                some: { userId: reviewPeerPrefix + id, role: "OWNER" },
              },
            },
            user: {
              memberships: { every: { circleId: `app-review-circle-${id}` } },
            },
          },
          select: { user: true },
        });
        if (!member) throw invalidLogin();
        const session = await ctx.context.internalAdapter.createSession(
          account.userId,
          true,
        );
        if (!session) throw invalidLogin();
        // Revocation deletes both the provider and sessions in one transaction.
        // Catch a revoke that committed while this login was being verified.
        if (
          !(await db.account.findUnique({
            where: { id: account.id },
            select: { id: true },
          }))
        ) {
          await ctx.context.internalAdapter.deleteSession(session.token);
          throw invalidLogin();
        }
        await setSessionCookie(ctx, { session, user: member.user }, true);
        return ctx.json({ success: true });
      },
    ),
  },
};
