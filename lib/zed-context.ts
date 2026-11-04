import { mentionText } from "@/lib/mentions";
import { zedUserId } from "@/lib/zed";

export const zedContextMessages = 80;
export const zedContextCharacters = 48_000;

export type ZedClock = {
  requestId: string;
  requestedAt: Date;
  now: Date;
  timeZone: string;
};

type MessageContent = {
  id: string;
  body: string;
  senderId: string | null;
  sender: { name: string } | null;
  createdAt: Date;
  mediaIds: string[];
};

export type ContextMessage = MessageContent & {
  sequence: number;
  replyToId: string | null;
  replyTo: MessageContent | null;
  reactions: { emoji: string; user: { name: string } }[];
  poll: {
    question: string;
    closedAt: Date | null;
    options: { label: string; _count: { votes: number } }[];
  } | null;
};

export function elapsedTime(milliseconds: number) {
  let seconds = Math.floor(Math.abs(milliseconds) / 1000);
  const parts: string[] = [];
  for (const [unit, size] of [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ] as const) {
    const count = Math.floor(seconds / size);
    if (count) parts.push(`${count} ${unit}${count === 1 ? "" : "s"}`);
    seconds %= size;
  }
  return parts.join(" ") || "0 seconds";
}

export function zedLocalTime(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function content(row: MessageContent, clock: ZedClock, maxText = 4000) {
  const text = mentionText(row.body);
  const age = clock.requestedAt.getTime() - row.createdAt.getTime();
  return {
    id: row.id,
    speakerId: row.senderId,
    speaker:
      row.senderId === zedUserId
        ? "Zed (AI)"
        : (row.sender?.name.slice(0, 100) ?? "Deleted member"),
    at: row.createdAt.toISOString(),
    localTime: zedLocalTime(row.createdAt, clock.timeZone),
    relativeToRequest: `${elapsedTime(age)} ${age >= 0 ? "before" : "after"} the request`,
    text: text.slice(0, maxText),
    attachmentCount: row.mediaIds.length,
    textTruncated: text.length > maxText,
  };
}

/** Newest first in, chronological records out. Never silently omit a middle row. */
export function zedHistoryPage(
  rows: ContextMessage[],
  clock: ZedClock,
  {
    maxMessages = zedContextMessages,
    budget = zedContextCharacters,
    contiguous = true,
  } = {},
) {
  const records = rows.slice(0, maxMessages).map((row) => ({
    ...content(row, clock),
    sequence: row.sequence,
    isRequest: row.id === clock.requestId,
    gapSincePreviousMessage: null as string | null,
    replyToId: row.replyToId,
    replyTo: row.replyTo ? content(row.replyTo, clock, 1000) : null,
    reactions: row.reactions.slice(0, 30).map(({ emoji, user }) => ({
      emoji,
      by: user.name.slice(0, 100),
    })),
    reactionsTruncated: row.reactions.length > 30,
    poll: row.poll,
    detailsTruncated: false,
  }));
  const page = {
    order: "oldest first",
    contiguous,
    timeZone: clock.timeZone,
    requestId: clock.requestId,
    requestAt: clock.requestedAt.toISOString(),
    requestLocalTime: zedLocalTime(clock.requestedAt, clock.timeZone),
    now: clock.now.toISOString(),
    nowLocalTime: zedLocalTime(clock.now, clock.timeZone),
    responseDelay: elapsedTime(
      clock.now.getTime() - clock.requestedAt.getTime(),
    ),
    hasMore: rows.length > records.length,
    oldestMessageId: records.at(-1)?.id ?? null,
    messages: records.reverse(),
  };
  const setGaps = () => {
    for (let i = 0; i < page.messages.length; i++) {
      page.messages[i].gapSincePreviousMessage =
        contiguous && i > 0
          ? elapsedTime(
              Date.parse(page.messages[i].at) -
                Date.parse(page.messages[i - 1].at),
            )
          : null;
    }
    page.oldestMessageId = page.messages[0]?.id ?? null;
  };
  setGaps();
  // Budget the entire envelope, including escaped text and relation data.
  while (JSON.stringify(page).length > budget && page.messages.length > 1) {
    page.messages.shift();
    page.hasMore = true;
    setGaps();
  }
  const newest = page.messages[0];
  if (newest) {
    while (JSON.stringify(page).length > budget && newest.reactions.length) {
      newest.reactions.pop();
      newest.reactionsTruncated = true;
    }
    if (JSON.stringify(page).length > budget && newest.poll) {
      newest.poll = null;
      newest.detailsTruncated = true;
    }
    if (JSON.stringify(page).length > budget && newest.replyTo) {
      newest.replyTo.text = newest.replyTo.text.slice(0, 200);
      newest.replyTo.textTruncated = true;
    }
    while (JSON.stringify(page).length > budget && newest.text.length) {
      newest.text = newest.text.slice(0, Math.floor(newest.text.length / 2));
      newest.textTruncated = true;
    }
  }
  return page;
}

export function rollingZedContext(rows: ContextMessage[], clock: ZedClock) {
  return JSON.stringify(zedHistoryPage(rows, clock));
}

/** Put speakers and time gaps on their own lines so the timeline is explicit. */
export function zedTranscript(rows: ContextMessage[], clock: ZedClock) {
  const { messages, ...window } = zedHistoryPage(rows, clock);
  return [
    JSON.stringify(window),
    ...messages.map((message) =>
      [
        message.gapSincePreviousMessage
          ? `Time since previous message: ${message.gapSincePreviousMessage}.`
          : null,
        `${message.isRequest ? "CURRENT REQUEST" : "MESSAGE"} ${message.id}`,
        `${JSON.stringify(message.speaker)} at ${message.localTime}, ${message.relativeToRequest}:`,
        JSON.stringify(message.text),
        message.textTruncated ? "Message text truncated." : null,
        message.replyToId
          ? `Quoted reply: ${JSON.stringify(message.replyTo ?? { id: message.replyToId, unavailable: true })}`
          : null,
        message.attachmentCount
          ? `Attachments: ${message.attachmentCount} (contents unavailable).`
          : null,
        message.reactions.length
          ? `Reactions: ${JSON.stringify(message.reactions)}`
          : null,
        message.reactionsTruncated ? "Reaction list truncated." : null,
        message.poll ? `Poll: ${JSON.stringify(message.poll)}` : null,
        message.detailsTruncated
          ? "Some message details omitted for space."
          : null,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n\n");
}
