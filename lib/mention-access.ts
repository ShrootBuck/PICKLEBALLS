import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { type MentionPerson, mentionToken, readMentions } from "@/lib/mentions";
import { getPrisma } from "@/lib/prisma";

const personSelect = {
  id: true,
  name: true,
  image: true,
  initials: true,
} as const;

export async function mentionCandidates(
  userId: string,
  scope: { circleId: string },
  tx: Prisma.TransactionClient = getPrisma(),
): Promise<MentionPerson[]> {
  const { circleId } = scope;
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
  return members.map(({ user }) => ({ ...user, circleId }));
}

export async function normalizeMentions(
  body: string,
  userId: string,
  scope: { circleId: string },
  tx: Prisma.TransactionClient,
  maxLength: number,
) {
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
