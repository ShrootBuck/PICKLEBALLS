import { open } from "node:fs/promises";
import { resolve } from "node:path";
import {
  provisionReviewCircle,
  revokeReviewAccess,
} from "@/lib/app-review-circle";
import { getPrisma } from "@/lib/prisma";

const [command, argument, ...extra] = process.argv.slice(2);
try {
  if (!argument || extra.length || !["create", "revoke"].includes(command))
    throw new Error(
      "Usage: app-review-circle.ts create <new-private-notes-file> | revoke <review-id>",
    );
  if (command === "revoke") {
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
      const review = await provisionReviewCircle();
      console.log(`Created private review circle. Review ID: ${review.id}`);
      await file.writeFile(
        [
          "Pickle Balls review access",
          "",
          "On the signed-out screen, Explore demo circle opens a local sample without any account.",
          "To exercise the live app, sign in with Apple on the iPhone. Open Your circles, paste the private invite below into Have an invitation?, and choose Join circle.",
          `${origin.origin}/join/${review.token}`,
          `This single-use invite expires ${review.expiresAt.toISOString()}.`,
          "",
          "The circle contains only sample material. Open Circle, then Review. Choose Review post on Riley's pink glass study, select Approve or Challenge, enter your verdict and tap Submit verdict. In Today, create a task and submit your own proof. Settings includes privacy, sign-in methods, notifications and deletion. Create a separate circle to exercise owner tools.",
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
