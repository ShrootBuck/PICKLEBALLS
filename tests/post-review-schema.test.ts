import { expect, test } from "bun:test";
import { postReviewSchema } from "@/lib/schemas";

test("approvals and challenges both require a nonblank comment", () => {
  const post = { id: "post", revision: 0 };
  for (const decision of ["APPROVED", "CHALLENGED"]) {
    for (const note of [undefined, "", "   ", "x".repeat(501)])
      expect(
        postReviewSchema.safeParse({ ...post, decision, note }).success,
      ).toBe(false);
    expect(
      postReviewSchema.parse({ ...post, decision, note: " Looks right " }).note,
    ).toBe("Looks right");
  }
});
