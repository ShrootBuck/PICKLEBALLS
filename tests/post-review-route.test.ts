import { beforeEach, expect, mock, test } from "bun:test";
import { DomainError } from "@/lib/errors";

mock.module("server-only", () => ({}));
const reviewResult = {
  replyId: "reply",
  canReview: false,
  reviewStatus: "PENDING",
  approvalCount: 1,
  requiredApprovals: 3,
};
const reviewPost = mock(async (..._args: unknown[]) => reviewResult);
const limitAction = mock(async (..._args: unknown[]) => {});
let sameOrigin = true;
let signedIn = true;
mock.module("@/lib/post-approvals", () => ({ reviewPost }));
mock.module("@/lib/rate-limit", () => ({ limitAction }));
mock.module("@/lib/request", () => ({
  hasSameOrigin: () => sameOrigin,
  getRequestMembership: async () =>
    signedIn
      ? {
          session: { user: { id: "reviewer" } },
          membership: { circleId: "circle" },
        }
      : null,
}));
const { POST } = await import("@/app/api/post-reviews/route");
const approval = {
  id: "post",
  revision: 0,
  decision: "APPROVED",
  note: "nice",
};
function submit(body = JSON.stringify(approval)) {
  return POST(
    new Request("http://localhost/api/post-reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );
}
beforeEach(() => {
  sameOrigin = true;
  signedIn = true;
  reviewPost.mockReset();
  reviewPost.mockResolvedValue(reviewResult);
  limitAction.mockReset();
});
test("POST connects approval to the authenticated circle and returns review progress", async () => {
  const response = await submit();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual(reviewResult);
  expect(reviewPost).toHaveBeenCalledWith("reviewer", "circle", approval);
  expect(limitAction).toHaveBeenCalledWith("reviewer", "reviews", 30, 60_000);
});
test("POST also forwards challenges", async () => {
  expect(
    (
      await submit(
        JSON.stringify({
          ...approval,
          decision: "CHALLENGED",
          note: "Missing signature",
        }),
      )
    ).status,
  ).toBe(201);
  expect(reviewPost).toHaveBeenCalledWith("reviewer", "circle", {
    ...approval,
    decision: "CHALLENGED",
    note: "Missing signature",
  });
});
test("rejects cross-origin requests before review", async () => {
  sameOrigin = false;
  expect((await submit()).status).toBe(403);
  expect(reviewPost).not.toHaveBeenCalled();
});
test("rejects unauthenticated requests before review", async () => {
  signedIn = false;
  expect((await submit()).status).toBe(401);
  expect(reviewPost).not.toHaveBeenCalled();
});
test("malformed JSON cannot create a review", async () => {
  expect((await submit("{")).status).toBe(400);
  expect(reviewPost).not.toHaveBeenCalled();
});
test("returns domain failures as actionable JSON", async () => {
  reviewPost.mockRejectedValueOnce(
    new DomainError("You already reviewed this post.", 409),
  );
  const response = await submit();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: "You already reviewed this post.",
  });
});
test("rate limiting prevents review writes", async () => {
  limitAction.mockRejectedValueOnce(new DomainError("Slow down.", 429));
  expect((await submit()).status).toBe(429);
  expect(reviewPost).not.toHaveBeenCalled();
});
