import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  MessageCircle,
  NotebookPen,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import {
  DemoReviewControls,
  DemoReviewLink,
  DemoReviewStatus,
} from "@/components/demo/demo-review";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  archiveHref,
  archiveWeeks,
  type CrewId,
  crew,
  crewIds,
  type DemoPost,
  demoPosts,
  pendingProof,
  photos,
  prettyDate,
  weekFor,
} from "@/lib/demo-circle";

export function CrewAvatar({ id }: { id: CrewId }) {
  return (
    <Avatar data-person={id}>
      <AvatarFallback>
        {crew[id].name
          .split(" ")
          .map((word) => word[0])
          .join("")}
      </AvatarFallback>
    </Avatar>
  );
}
export function CrewLink({ id }: { id: CrewId }) {
  return (
    <Link href={`/demo/crew#${id}`} className="demo-person">
      <CrewAvatar id={id} />
      {crew[id].name}
    </Link>
  );
}
export function DemoSidebar({ start }: { start?: string }) {
  return (
    <aside className="demo-sidebar">
      <nav aria-label="Browse the month" className="demo-side-section">
        <h2>Circle archive</h2>
        <div className="demo-week-list">
          {archiveWeeks.map((week) => (
            <Link
              key={week.start}
              href={archiveHref(week.start)}
              aria-current={week.start === start ? "page" : undefined}
            >
              {week.label}
              <ArrowRight aria-hidden="true" size={14} />
            </Link>
          ))}
        </div>
      </nav>
      <section className="demo-side-section demo-side-crew">
        <h2>The crew</h2>
        {crewIds.map((id) => (
          <CrewLink key={id} id={id} />
        ))}
      </section>
    </aside>
  );
}
export function DemoPostCard({
  post,
  detail = false,
}: {
  post: DemoPost;
  detail?: boolean;
}) {
  const href = `/demo/posts/${post.slug}`;
  const pending = post.slug === pendingProof;
  const date = prettyDate(post.date);
  const Heading = detail ? "h1" : "h3";
  const evidence = post.evidence;
  return (
    <article className="demo-post" aria-label={post.title}>
      <header className="demo-post-byline">
        <CrewLink id={post.author} />
        <span className="demo-meta">
          {post.kind} · <time dateTime={post.date}>{date}</time>
        </span>
      </header>
      <Heading className="demo-post-title">
        {detail ? post.title : <Link href={href}>{post.title}</Link>}
      </Heading>
      <p className="demo-post-body">{post.body}</p>
      {evidence?.photo && (
        <Link
          href={detail ? `/demo/${evidence.photo}.webp` : href}
          className="demo-photo"
        >
          <Image
            src={`/demo/${evidence.photo}.webp`}
            alt={photos[evidence.photo]}
            width={1100}
            height={620}
            sizes="(max-width: 767px) 94vw, 640px"
            loading={pending ? "eager" : "lazy"}
          />
        </Link>
      )}
      {detail && evidence?.note && (
        <section className="demo-notebook">
          <h2>
            <NotebookPen size={16} />
            Notebook
          </h2>
          <p>{evidence.note}</p>
        </section>
      )}
      <div className="demo-post-footer">
        {pending ? (
          <DemoReviewStatus />
        ) : (
          <span className="demo-meta flex items-center gap-1">
            <CheckCheck size={15} aria-hidden="true" /> Verified
          </span>
        )}
        {!detail && (
          <Link
            href={`${href}#conversation`}
            className="demo-meta flex items-center gap-1"
            aria-label={`${post.replies.length} replies on ${post.title}`}
          >
            <MessageCircle size={14} />
            {post.replies.length}
          </Link>
        )}
        {!detail &&
          (pending ? (
            <DemoReviewLink href={href} />
          ) : (
            <Link className="demo-action" href={href}>
              Open post <ArrowRight size={13} />
            </Link>
          ))}
      </div>
      {detail && (
        <>
          <section id="conversation" className="demo-conversation">
            <h2>Conversation</h2>
            {post.replies.map(([author, body]) => (
              <div className="demo-reply" key={body}>
                <CrewAvatar id={author} />
                <div>
                  <Link
                    href={`/demo/crew#${author}`}
                    className="text-sm font-semibold"
                  >
                    {crew[author].name}
                  </Link>
                  <p>{body}</p>
                </div>
              </div>
            ))}
          </section>
          {pending && <DemoReviewControls />}
        </>
      )}
    </article>
  );
}
export function DemoBack({ post }: { post: DemoPost }) {
  const week = weekFor(post.date);
  return (
    <Link href={archiveHref(week.start)} className="demo-back">
      <ArrowLeft size={15} /> Feed · {week.label}
    </Link>
  );
}
export function CrewRoster() {
  return (
    <div className="demo-crew-grid">
      {crewIds.map((id) => {
        const posts = demoPosts.filter((post) => post.author === id);
        return (
          <section id={id} className="demo-member" key={id}>
            <CrewAvatar id={id} />
            <h2>{crew[id].name}</h2>
            <p>{crew[id].bio}</p>
            <h3>Recent posts</h3>
            {posts.slice(0, 3).map((post) => (
              <Link key={post.slug} href={`/demo/posts/${post.slug}`}>
                {post.title}
                <ArrowRight size={13} />
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}
