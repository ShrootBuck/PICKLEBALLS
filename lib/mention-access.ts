import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { allowedCommunityText } from "@/lib/community-text";
import { DomainError } from "@/lib/errors";
import { type MentionPerson, mentionToken, readMentions } from "@/lib/mentions";
import { getPrisma } from "@/lib/prisma";
import { zedMentionPerson } from "@/lib/zed";

const personSelect = {
  id: true,
  name: true,
  image: true,
  initials: true,
} as const;

export async function mentionCandidates(
  userId: string,
  scope: { circleId?: string; conversationId?: string },
  tx: Prisma.TransactionClient = getPrisma(),
): Promise<MentionPerson[]> {
  let circleId = scope.circleId;
  if (scope.conversationId) {
    const conversation = await tx.directConversation.findFirst({
      where: {
        id: scope.conversationId,
        OR: [
          { userAId: userId },
          { userBId: userId },
          { circle: { memberships: { some: { userId } } } },
        ],
      },
    });
    if (!conversation) throw new DomainError("Conversation not found.", 404);
    if (conversation.circleId) circleId = conversation.circleId;
    else {
      // A profile is visible through a shared circle. Do not expose a private chat to other members.
      const people = await tx.user.findMany({
        where: {
          id: {
            in: [conversation.userAId, conversation.userBId].filter(
              (id): id is string => Boolean(id),
            ),
          },
        },
        select: {
          ...personSelect,
          memberships: {
            where: { circle: { memberships: { some: { userId } } } },
            select: { circleId: true },
            orderBy: { createdAt: "asc" },
            take: 1,
          },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      return people.flatMap(({ memberships, ...person }) =>
        memberships[0]
          ? [{ ...person, circleId: memberships[0].circleId }]
          : [],
      );
    }
  }
  if (
    !circleId ||
    !(await tx.membership.findUnique({
      where: { userId_circleId: { userId, circleId } },
      select: { userId: true },
    }))
  )
    throw new DomainError("Circle not found.", 404);
  const members = await tx.membership.findMany({
    where: { circleId },
    select: { user: { select: personSelect } },
    orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
  });
  const people = members.map(({ user }) => ({ ...user, circleId }));
  // Zed belongs in the group chat picker, never in posts, DMs or private notes.
  return scope.conversationId
    ? [zedMentionPerson(circleId), ...people]
    : people;
}

export async function normalizeMentions(
  body: string,
  userId: string,
  scope: { circleId?: string; conversationId?: string },
  tx: Prisma.TransactionClient,
  maxLength: number,
) {
  if (!allowedCommunityText(body))
    throw new DomainError(
      "Remove threats or harassment before sharing this text.",
    );
  const mentions = readMentions(body);
  if (!mentions.length) return body;
  const candidates = await mentionCandidates(userId, scope, tx);
  const people = new Map(candidates.map((person) => [person.id, person]));
  let result = "";
  let offset = 0;
  for (const mention of mentions) {
    const person = people.get(mention.userId);
    result +=
      body.slice(offset, mention.start) +
      (person ? mentionToken(person) : mention.label);
    offset = mention.end;
  }
  result += body.slice(offset);
  if (result.length > maxLength)
    throw new DomainError(
      "This is too long after adding mentions. Shorten the text and try again.",
    );
  return result;
}
