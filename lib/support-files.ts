import "server-only";

import { randomUUID } from "node:crypto";
import { deleteSupportAttachments } from "@/lib/deletion-storage";
import { DomainError } from "@/lib/errors";
import { sanitizeImage } from "@/lib/image";
import { getPrisma } from "@/lib/prisma";
import { putMedia } from "@/lib/r2";
import { isSuperAdmin } from "@/lib/super-admin";
import { supportFileBytes } from "@/lib/support-types";
import { serializable } from "@/lib/transaction";

export async function saveSupportScreenshot(userId: string, file: File) {
  if (!file.size || file.size > supportFileBytes)
    throw new DomainError("Choose an image up to 5 MB.");
  const image = await sanitizeImage(file);
  const id = randomUUID();
  const objectKey = `support/${id}`;
  const name =
    (file.name.split(/[\\/]/).pop() || "Screenshot")
      .replace(/\p{Cc}/gu, "")
      .slice(0, 160) || "Screenshot";
  // Persist before uploading so a crashed upload is found by orphan cleanup.
  await getPrisma().supportAttachment.create({
    data: { id, ownerId: userId, name, objectKey },
  });
  try {
    await putMedia(objectKey, image.data, image.mimeType);
    await getPrisma().supportAttachment.update({
      where: { id },
      data: { ready: true },
    });
    return { id, name };
  } catch (error) {
    await serializable((tx) => deleteSupportAttachments(tx, { id }));
    throw error;
  }
}

export async function authorizedSupportScreenshot(userId: string, id: string) {
  const row = await getPrisma().supportAttachment.findUnique({
    where: { id },
    include: { message: { include: { thread: { select: { userId: true } } } } },
  });
  if (!row?.ready) return null;
  if (!row.message) return row.ownerId === userId ? row : null;
  if (!row.message.internal && row.message.thread.userId === userId) return row;
  return (await isSuperAdmin(userId)) ? row : null;
}
