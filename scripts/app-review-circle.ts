import { open } from "node:fs/promises";
import { resolve } from "node:path";
import {
  provisionReviewCircle,
  revokeReviewAccess,
} from "@/lib/app-review-circle";
import { createGroupInvite, groupInviteView } from "@/lib/group-invites";
import { getPrisma } from "@/lib/prisma";
import { reviewPeerPrefix } from "@/lib/review-peer";

// Only this operator command can issue a standing link. Normal owner links
// are limited to 1, 7 or 30 days. The database requires a finite expiry.
const reviewPrefix = "app-review-circle-";
const sharedLink = {
  circleId: { startsWith: reviewPrefix },
  expiresAt: { gte: new Date("9999-01-01T00:00:00Z") },
  revokedAt: null,
};

async function sharedReview(origin: string) {
  const db = getPrisma();
  let link = await db.circleInviteLink.findFirst({ where: sharedLink });
  if (!link) {
    const sample = await provisionReviewCircle();
    // The sample generator also creates a personal invite. Never distribute it.
    await revokeReviewAccess(sample.id);
    const days = Math.floor((Date.UTC(9999, 11, 31) - Date.now()) / 86_400_000);
    link = await createGroupInvite(sample.circleId, days);
  }
  const id = link.circleId.slice(reviewPrefix.length);
  const owner = await db.membership.findFirst({
    where: {
      circleId: link.circleId,
      role: "OWNER",
      userId: reviewPeerPrefix + id,
    },
    select: { circle: { select: { timeZone: true } } },
  });
  if (!owner) throw new Error("Expected an isolated App Review circle.");
  const { url } = await groupInviteView(link, origin, owner.circle.timeZone);
  if (!url)
    throw new Error(
      "Cannot recover the review link. Revoke it before replacing it.",
    );
  return {
    id,
    url,
    access:
      "This is a reusable link for the shared Sunday Studio review circle. Anyone with the link can join, so please use sample data only. Returning reviewers can select the circle directly.",
  };
}

async function singleReview(origin: string) {
  const review = await provisionReviewCircle();
  return {
    id: review.id,
    url: `${origin}/join/${review.token}`,
    access: `This single-use invite expires ${review.expiresAt.toISOString()}.`,
  };
}

const [command, argument, ...extra] = process.argv.slice(2);
try {
  if (
    !argument ||
    extra.length ||
    !["create", "shared", "revoke", "revoke-link"].includes(command)
  )
    throw new Error(
      "Usage: app-review-circle.ts create|shared <new-private-notes-file> | revoke|revoke-link <review-id>",
    );
  if (command === "revoke-link") {
    const result = await getPrisma().circleInviteLink.updateMany({
      where: { ...sharedLink, circleId: reviewPrefix + argument },
      data: { revokedAt: new Date() },
    });
    if (!result.count)
      throw new Error("No active shared review link for this ID.");
    console.log("Shared invite revoked. Existing memberships are unchanged.");
  } else if (command === "revoke") {
    await revokeReviewAccess(argument);
    console.log(
      "Review invitation revoked and any redeemed membership removed.",
    );
  } else {
    const origin = new URL(
      process.env.NEXT_PUBLIC_APP_URL ||
        process.env.BETTER_AUTH_URL ||
        (process.env.NODE_ENV === "production"
          ? "https://pickle-balls.com"
          : "http://localhost:3000"),
    );
    if (
      origin.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(origin.hostname)
    )
      throw new Error("Configure the public HTTPS application URL.");
    // Open exclusively before creating any rows; retries never overwrite a credential.
    const file = await open(resolve(argument), "wx", 0o600);
    try {
      const review =
        command === "shared"
          ? await sharedReview(origin.origin)
          : await singleReview(origin.origin);
      console.log(`Private review circle. Review ID: ${review.id}`);
      await file.writeFile(
        [
          "Pickle Balls review access",
          "",
          ...(command === "shared"
            ? [
                "Tap Demo sign-in next to Privacy on the welcome screen. Enter the username and password in Sign-In Information and tap Sign in to demo. This opens Sunday Studio directly. No invitation or verification code is needed. If already signed in, use Settings > Sign out first.",
                "",
                "The shared account can post and review in this sample circle. Use sample data only. Membership and identity changes are disabled on the demo account. There is no purchase or subscription.",
                "",
                "Optional separate account for testing ownership, linking or deletion: sign out, tap Continue with Apple and use your Apple test account. Create a separate circle or join the sample below.",
              ]
            : ["Tap Continue with Apple and use your Apple test account."]),
          "",
          "If a circle is already open, go to Settings and tap Switch circles. In Your circles, paste this link under Have an invitation? and tap Join circle.",
          review.url,
          review.access,
          "",
          "Open Feed to see Riley's pink glass study. In Circle, open Review to approve or challenge a pending post. Pending posts can be verified automatically over time. From Today, tap + and choose Task to create a task, open it and submit photo or video proof. To test owner tools, create a separate circle. Settings includes notifications and account deletion.",
          "",
          "The + menu also includes Sleep and Screen time. Both are optional. For Sleep, choose a sample Apple Health or Garmin Connect screenshot from Files. Sleep shares only the duration with the circle. Screen Time shares a valid screenshot and its results. Both flows explain third-party AI processing and ask permission before sending data to the AI provider.",
          "",
          "Operator reference (omit from App Review notes):",
          `Review ID: ${review.id}`,
          "",
        ].join("\n"),
      );
      console.log(`Private App Review notes written to ${resolve(argument)}.`);
    } finally {
      await file.close();
    }
  }
} finally {
  await getPrisma().$disconnect();
}
