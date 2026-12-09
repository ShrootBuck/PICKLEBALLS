import "server-only";
import { memberHref, postHref } from "@/lib/navigation";
import { postKindOf } from "@/lib/posts";
import { getPrisma } from "@/lib/prisma";

// Old inbox and shared links remain useful after the board moves into profiles.
export async function resolveLegacyFocus(
  circleId: string,
  focusId: string,
): Promise<string | null> {
  const prisma = getPrisma();
  const [post, reply, task, checkIn] = await Promise.all([
    prisma.post.findFirst({
      where: { circleId, id: focusId },
      select: { id: true, kind: true },
    }),
    prisma.socialReply.findFirst({
      where: { circleId, id: focusId, postId: { not: null } },
      select: { post: { select: { id: true, kind: true } } },
    }),
    prisma.commitment.findFirst({
      where: { circleId, id: focusId },
      select: { userId: true, day: true, id: true },
    }),
    prisma.checkIn.findFirst({
      where: { circleId, id: focusId },
      select: {
        updates: {
          orderBy: { post: { createdAt: "desc" } },
          take: 1,
          select: { id: true },
        },
      },
    }),
  ]);
  if (post) return postHref(circleId, postKindOf[post.kind], post.id);
  if (reply?.post)
    return `${postHref(circleId, postKindOf[reply.post.kind], reply.post.id)}&focus=${encodeURIComponent(focusId)}#comments`;
  if (task)
    return `${memberHref(circleId, task.userId, "tasks", task.day.toISOString().slice(0, 10))}&focus=${encodeURIComponent(task.id)}#task-${encodeURIComponent(task.id)}`;
  if (checkIn?.updates[0])
    return postHref(circleId, "check-in", checkIn.updates[0].id);
  return null;
}
