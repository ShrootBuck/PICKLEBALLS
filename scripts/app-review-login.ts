import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { issueReviewLogin, revokeReviewLogin } from "@/lib/app-review-circle";
import { getPrisma } from "@/lib/prisma";

const [command, id, path, ...extra] = process.argv.slice(2);
try {
  if (
    !z.uuidv4().safeParse(id).success ||
    extra.length ||
    !((command === "issue" && path) || (command === "revoke" && !path))
  ) {
    throw new Error(
      "Usage: app-review-login.ts issue REVIEW-ID NEW-FILE | revoke REVIEW-ID",
    );
  }
  if (command === "revoke") {
    await revokeReviewLogin(id);
    console.log("Revoked the demo login and its active sessions.");
  } else {
    const file = await open(resolve(path), "wx", 0o600);
    try {
      const login = await issueReviewLogin(id);
      await file.writeFile([login.username, login.password, ""].join("\n"));
      console.log("Wrote the demo credentials to the private file.");
    } finally {
      await file.close();
    }
  }
} finally {
  await getPrisma().$disconnect();
}
