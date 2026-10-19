import { z } from "zod";

export const supportCategories = {
  BUG: "Report a problem",
  FEEDBACK: "Share feedback",
  QUESTION: "Ask for help",
} as const;
export const supportCategoryLabels = {
  BUG: "Problem",
  FEEDBACK: "Feedback",
  QUESTION: "Question",
} as const;
export type SupportCategory = keyof typeof supportCategories;
export type SupportStatus = "OPEN" | "RESOLVED";
export const supportFileBytes = 5 * 1024 * 1024;
export const supportFileCount = 3;
export const supportChangedEvent = "pb:support-changed";

// Only a page path and deliberately selected diagnostics may be submitted.
// Strip query strings and fragments, which can contain invites or private text.
export function supportPagePath(value: string) {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\"))
    return "";
  const path = value.split(/[?#]/, 1)[0].slice(0, 300);
  // Invite tokens live in the path rather than the query string.
  return /^\/join(?:\/|$)/i.test(path) ? "/join/[invite]" : path;
}
export const supportContextSchema = z.object({
  page: z.string().max(2000).transform(supportPagePath).optional(),
  browser: z.string().max(500).optional(),
  viewport: z
    .string()
    .regex(/^\d{1,5} x \d{1,5}$/)
    .optional(),
  screen: z
    .string()
    .regex(/^\d{1,5} x \d{1,5}$/)
    .optional(),
  pixelRatio: z.number().positive().max(100).optional(),
  language: z.string().max(100).optional(),
  timeZone: z.string().max(100).optional(),
  displayMode: z.enum(["Browser", "Installed app", "Fullscreen"]).optional(),
  reducedMotion: z.enum(["Reduce", "No preference"]).optional(),
  errorId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,100}$/)
    .optional(),
});
export type SupportContext = z.infer<typeof supportContextSchema>;
export const supportContextLabels: Record<keyof SupportContext, string> = {
  page: "Page",
  browser: "Browser",
  viewport: "Window size",
  screen: "Screen size",
  pixelRatio: "Display pixel ratio",
  language: "Language",
  timeZone: "Time zone",
  displayMode: "App mode",
  reducedMotion: "Motion preference",
  errorId: "Error reference",
};
export function supportContextEntries(context: SupportContext) {
  return (Object.keys(supportContextLabels) as (keyof SupportContext)[])
    .filter((key) => context[key] !== undefined)
    .map((key) => ({ label: supportContextLabels[key], value: context[key] }));
}
export const supportMessageSchema = z
  .object({
    clientId: z.string().uuid(),
    body: z.string().trim().max(8000),
    attachmentIds: z
      .array(z.string().min(1).max(100))
      .max(supportFileCount)
      .default([]),
    internal: z.boolean().default(false),
    resolve: z.boolean().default(false),
  })
  .refine((value) => value.body.length > 0 || value.attachmentIds.length > 0, {
    message: "Write a message or attach a screenshot.",
  });
export const supportCreateSchema = z.object({
  clientId: z.string().uuid(),
  subject: z.string().trim().min(1).max(160),
  category: z.enum(["BUG", "FEEDBACK", "QUESTION"]),
  body: z.string().trim().min(1).max(8000),
  attachmentIds: z
    .array(z.string().min(1).max(100))
    .max(supportFileCount)
    .default([]),
  context: supportContextSchema.optional(),
});
export const supportActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("read"),
    through: z.number().int().min(0).max(2147483647),
  }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["OPEN", "RESOLVED"]),
    clientId: z.string().uuid(),
  }),
  z.object({ action: z.literal("priority"), priority: z.boolean() }),
]);
export const supportListSchema = z.object({
  q: z.string().trim().max(160).default(""),
  category: z.enum(["BUG", "FEEDBACK", "QUESTION"]).optional(),
  filter: z
    .enum(["open", "needs-reply", "unread", "resolved", "all"])
    .default("open"),
  page: z.coerce.number().int().min(0).max(10000).default(0),
});
export type SupportListQuery = z.infer<typeof supportListSchema>;
export type SupportPerson = {
  id: string;
  name: string;
  image: string | null;
  initials: string;
};
export type SupportAttachment = { id: string; name: string };
export type SupportMessage = {
  id: string;
  clientId: string;
  sequence: number;
  body: string;
  staff: boolean;
  internal: boolean;
  system: boolean;
  createdAt: string;
  author: SupportPerson | null;
  attachments: SupportAttachment[];
};
export type SupportListItem = {
  id: string;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  priority: boolean;
  needsReply: boolean;
  unread: boolean;
  createdAt: string;
  lastMessageAt: string;
  user: SupportPerson;
  preview: string;
};
export type SupportList = {
  items: SupportListItem[];
  hasMore: boolean;
  counts: { open: number; needsReply: number; unread: number };
};
export type SupportThread = SupportListItem & {
  sequence: number;
  context: SupportContext | null;
  release: string | null;
  messages: SupportMessage[];
  hasEarlier: boolean;
};
