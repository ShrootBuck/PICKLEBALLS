import { type MentionPerson, readMentions } from "@/lib/mentions";

// A service identity, never a circle member or an authenticated account.
export const zedUserId = "system-zed";
export const zedPerson = {
  id: zedUserId,
  name: "Zed",
  initials: "🤖",
  image: "/zed-avatar.png",
} as const;
export const zedMentionPerson = (circleId: string): MentionPerson => ({
  ...zedPerson,
  circleId,
});

/** Accept picker mentions and typed @Zed, but not code, links or email addresses. */
export function mentionsZed(body: string, circleId: string) {
  for (let offset = 0; offset < body.length; offset++) {
    if (body[offset] === "\\") {
      offset++;
      continue;
    }
    if (body[offset] === "`" || body.slice(offset, offset + 3) === "~~~") {
      let end = offset + 1;
      while (body[end] === body[offset]) end++;
      const delimiter = body.slice(offset, end);
      const close = body.indexOf(delimiter, end);
      if (close !== -1) offset = close + delimiter.length - 1;
      else if (delimiter.length >= 3) return false;
      else offset = end - 1;
      continue;
    }
    if (body[offset] === "[") {
      const link = body.slice(offset).match(/^\[[^\]\n]*\]\([^)]*\)/)?.[0];
      if (link) {
        if (
          readMentions(link).some(
            (m) => m.userId === zedUserId && m.circleId === circleId,
          )
        )
          return true;
        offset += link.length - 1;
        continue;
      }
    }
    if (
      (offset === 0 || /[\s([{]/.test(body[offset - 1])) &&
      /^@zed(?![\p{L}\p{N}_-])/iu.test(body.slice(offset))
    )
      return true;
  }
  return false;
}

export type ZedReplyState = {
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  errorCode: string | null;
};

export function zedReplyStatus(state: ZedReplyState | null | undefined) {
  if (state?.status === "PENDING" || state?.status === "RUNNING")
    return "Zed is thinking...";
  if (state?.status !== "FAILED") return null;
  if (state.errorCode === "AI_RATE_LIMIT")
    return "Zed's hourly limit was reached. Try mentioning @Zed again later.";
  if (state.errorCode === "UNAVAILABLE")
    return "Zed is unavailable right now. Try mentioning @Zed again later.";
  return "Zed couldn't reply. Mention @Zed again to retry.";
}
