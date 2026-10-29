import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  directMessageSchema,
  messagePreview,
} from "@/lib/direct-message-types";
import { mediaIdsSchema, uploadTicketSchema } from "@/lib/media-policy";
import { legacyMessageFiles } from "@/lib/message-file-compatibility";
import {
  maxMessageFileBytes,
  messageFileType,
  messageUploadSchema,
  safeFileName,
} from "@/lib/message-file-policy";

test("message files accept 1 GB and ten attachments, without broadening proof uploads", () => {
  const upload = {
    uploadKey: randomUUID(),
    directConversationId: "chat",
    fileName: "archive.zip",
    mimeType: "application/zip",
    sizeBytes: maxMessageFileBytes,
  };
  expect(messageUploadSchema.safeParse(upload).success).toBe(true);
  expect(
    messageUploadSchema.safeParse({
      ...upload,
      sizeBytes: maxMessageFileBytes + 1,
    }).success,
  ).toBe(false);
  expect(
    messageUploadSchema.safeParse({ ...upload, sizeBytes: 0 }).success,
  ).toBe(false);
  const ids = Array.from({ length: 10 }, () => `f_${randomUUID()}`);
  const message = { clientId: randomUUID(), mediaIds: ids };
  expect(directMessageSchema.safeParse(message).success).toBe(true);
  expect(
    directMessageSchema.safeParse({
      ...message,
      mediaIds: [...ids, `f_${randomUUID()}`],
    }).success,
  ).toBe(false);
  expect(
    directMessageSchema.safeParse({ ...message, mediaIds: [ids[0], ids[0]] })
      .success,
  ).toBe(false);
  expect(mediaIdsSchema.safeParse(ids.slice(0, 1)).success).toBe(false);
  expect(uploadTicketSchema.safeParse(upload).success).toBe(false);
});
test("arbitrary active content stays a download, supported media keeps previews", () => {
  expect(
    messageFileType({ name: "app.ts", type: "text/typescript", size: 123 }),
  ).toBe("application/octet-stream");
  expect(
    messageFileType({ name: "page.html", type: "text/html", size: 100 }),
  ).toBe("application/octet-stream");
  expect(
    messageFileType({ name: "diagram.svg", type: "image/svg+xml", size: 100 }),
  ).toBe("application/octet-stream");
  expect(
    messageFileType({ name: "photo.png", type: "image/png", size: 100 }),
  ).toBe("image/png");
  expect(
    messageFileType({
      name: "huge.png",
      type: "image/png",
      size: maxMessageFileBytes,
    }),
  ).toBe("application/octet-stream");
  expect(safeFileName("..\\hello\r\n/世界\u202e.pdf")).toBe(
    ".._hello___世界_.pdf",
  );
});
test("older clients receive a readable notice, including quoted files", () => {
  const file = `f_${randomUUID()}`,
    image = `i_${randomUUID()}`;
  const message = {
    body: "Here you go",
    mediaIds: [file, image],
    replyTo: { body: "", mediaIds: [file] },
  };
  const result = legacyMessageFiles({ messages: [message] });
  expect(result.messages[0].mediaIds).toEqual([image]);
  expect(result.messages[0].body).toContain("Here you go\nA file was shared.");
  expect(result.messages[0].replyTo.mediaIds).toEqual([]);
  expect(message.mediaIds).toEqual([file, image]);
  expect(
    messagePreview({
      id: "x",
      senderId: null,
      sender: null,
      body: "",
      mediaIds: [file],
      deletedAt: null,
    }),
  ).toBe("File");
});
