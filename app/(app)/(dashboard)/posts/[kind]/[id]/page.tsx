import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleDestination } from "@/components/circles/circle-destination";
import { BackButton } from "@/components/social/back-button";
import { PostCard } from "@/components/social/post-card";
import { toThreadReply } from "@/components/squad/proof-helpers";
import { SocialReplyThread } from "@/components/squad/social-reply-thread";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { Prisma } from "@/generated/prisma/client";
import { likeInclude } from "@/lib/like-summary";
import { visibility } from "@/lib/moderation";
import { postHref } from "@/lib/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePageMembership } from "@/lib/request";
import { getPost, socialAuthorSelect } from "@/lib/social-data";

export const metadata: Metadata = { title: "Post" };

export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; id: string }>;
  searchParams: Promise<{
    circle?: string;
    focus?: string;
  }>;
}) {
  const { session, membership } = await requirePageMembership();
  const hidden = await visibility(session.user.id, membership.circleId);
  const replyWhere = {
    authorId: { notIn: hidden.users },
    id: { notIn: hidden.ids("reply") },
  };
  const replyInclude = {
    where: replyWhere,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    include: {
      ...likeInclude(session.user.id),
      author: { select: socialAuthorSelect },
    },
  } satisfies Prisma.SocialReplyFindManyArgs;
  const { kind, id } = await params;
  const query = await searchParams;
  if (
    (kind !== "proof" &&
      kind !== "check-in" &&
      kind !== "streak" &&
      kind !== "screen-time") ||
    id.length > 100
  )
    notFound();
  if (
    typeof query.circle === "string" &&
    query.circle !== membership.circleId
  ) {
    const allowed = await getPrisma().membership.findUnique({
      where: {
        userId_circleId: { userId: session.user.id, circleId: query.circle },
      },
    });
    if (!allowed) notFound();
    const destination = new URLSearchParams({ circle: query.circle });
    if (typeof query.focus === "string") destination.set("focus", query.focus);
    return (
      <CircleDestination
        circleId={query.circle}
        destination={`/posts/${kind}/${encodeURIComponent(id)}?${destination}`}
      />
    );
  }
  const circleId = membership.circleId;
  const post = await getPost(session.user.id, circleId, id);
  if (!post) notFound();
  const replies = await getPrisma().socialReply.findMany({
    ...replyInclude,
    take: 51,
    where: { ...replyWhere, circleId, postId: id },
  });
  const subject =
    post.kind === "proof"
      ? post.title
      : `${post.author.name}’s ${post.kind === "check-in" ? "check-in" : post.kind === "streak" ? "streak" : "screen time"}`;
  return (
    <>
      <BackButton />
      <h1 className="sr-only">{subject}</h1>
      {post.kind === "proof" && post.replacementId && (
        <Alert>
          <AlertTitle>Earlier proof</AlertTitle>
          <AlertDescription>
            This attempt was replaced.
            <Link
              className="underline"
              href={postHref(circleId, "proof", post.replacementId)}
            >
              View the replacement
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <PostCard post={post} detail />
      <section id="comments" className="scroll-mt-6">
        <h2 className="mb-4 text-base font-semibold">Comments</h2>
        <SocialReplyThread
          key={id}
          targetType="POST"
          targetId={id}
          initialReplies={replies.slice(0, 50).map(toThreadReply)}
          initialHasMore={replies.length > 50}
          focusId={typeof query.focus === "string" ? query.focus : undefined}
          currentUserId={session.user.id}
          review={post.canReview ? post : undefined}
          contextLabel={`Commenting on ${subject}`}
          replyLabel="Add a comment"
          defaultExpanded
          composerVisible
          scrollOnExpand={false}
        />
      </section>
      {post.kind === "proof" && post.previousAttemptId && (
        <section className="post-detail-section">
          <Button
            nativeButton={false}
            variant="link"
            className="mt-3 px-0"
            render={
              <Link
                href={postHref(circleId, "proof", post.previousAttemptId)}
              />
            }
          >
            View earlier attempt
          </Button>
        </section>
      )}
    </>
  );
}
