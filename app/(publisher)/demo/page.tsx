import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DemoPostCard, DemoSidebar } from "@/components/demo/demo-circle";
import {
  archiveHref,
  archiveWeeks,
  demoPosts,
  weekFor,
} from "@/lib/demo-circle";

export const metadata: Metadata = {
  title: "Explore a demo circle",
  description:
    "Follow four fictional friends through a month of tasks, check-ins, streaks and peer reviews in Pickle Balls.",
};
export default async function DemoFeed({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const { week } = await searchParams;
  const selected =
    week === undefined
      ? archiveWeeks[0]
      : archiveWeeks.find((item) => item.start === week);
  if (!selected) notFound();
  const posts = demoPosts.filter(
    (post) => weekFor(post.date).start === selected.start,
  );
  const index = archiveWeeks.indexOf(selected);
  return (
    <div className="demo-columns">
      <section className="demo-timeline">
        <div className="demo-section-heading">
          <h1>Circle feed</h1>
          <p>{selected.label}, 2026</p>
        </div>
        {posts.map((post) => (
          <DemoPostCard key={post.slug} post={post} />
        ))}
        <nav aria-label="Adjacent weeks" className="demo-pager">
          {index + 1 < archiveWeeks.length && (
            <Link href={archiveHref(archiveWeeks[index + 1].start)}>
              ← Older posts
            </Link>
          )}
          {index > 0 && (
            <Link href={archiveHref(archiveWeeks[index - 1].start)}>
              Newer posts →
            </Link>
          )}
        </nav>
      </section>
      <DemoSidebar start={selected.start} />
    </div>
  );
}
