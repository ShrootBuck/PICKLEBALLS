import { mentionText } from "@/lib/mentions";
import { zedUserId } from "@/lib/zed";

export const zedContextMessages = 40;
export const zedContextCharacters = 24_000;

type ContextMessage = {
  id: string;
  body: string;
  senderId: string | null;
  sender: { name: string } | null;
  createdAt: Date;
  mediaIds: string[];
  replyToId: string | null;
};

/** Input is newest first. Budget the serialized records, including names/metadata. */
export function rollingZedContext(rows: ContextMessage[]) {
  const messages: string[] = [];
  let remaining = zedContextCharacters - 2;
  for (const row of rows.slice(0, zedContextMessages)) {
    const record = {
      id: row.id,
      speaker:
        row.senderId === zedUserId
          ? "Zed (AI)"
          : (row.sender?.name.slice(0, 100) ?? "Deleted member"),
      at: row.createdAt.toISOString(),
      text: mentionText(row.body),
      attachmentCount: row.mediaIds.length,
      replyToId: row.replyToId,
      textTruncated: false,
    };
    let entry = JSON.stringify(record);
    // Even control-character-heavy input must retain the triggering message.
    if (!messages.length) {
      while (entry.length + 1 > remaining && record.text.length) {
        record.text = record.text.slice(
          0,
          -Math.max(1, Math.ceil((entry.length + 1 - remaining) / 6)),
        );
        record.textTruncated = true;
        entry = JSON.stringify(record);
      }
    }
    if (entry.length + 1 > remaining) break;
    messages.push(entry);
    remaining -= entry.length + 1;
  }
  return `[${messages.reverse().join(",")}]`;
}
