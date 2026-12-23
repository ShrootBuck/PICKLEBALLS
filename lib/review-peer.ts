import { DomainError } from "@/lib/errors";

// Sample peers in App Review circles can never sign in or link an account.
export const reviewPeerPrefix = "app-review-peer-";

// The separate demo member can sign in, but cannot change its identity or
// memberships. The sample owner remains inaccessible.
export const reviewMemberPrefix = "app-review-member-";
export const reviewIssuer = "urn:pickle-balls:app-review";
export function isReviewMember(id: string) {
  return id.startsWith(reviewMemberPrefix);
}
export function requirePersonalAccount(userId: string) {
  if (isReviewMember(userId))
    throw new DomainError(
      "This shared demo is limited to Sunday Studio. Sign in with your own account to do that.",
      403,
    );
}
