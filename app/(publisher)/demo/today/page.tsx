import { Flame } from "lucide-react";
import Link from "next/link";
import { CrewAvatar, DemoSidebar } from "@/components/demo/demo-circle";
import {
  DemoReviewLink,
  DemoReviewStatus,
} from "@/components/demo/demo-review";
import { type CrewId, crew, pendingProof } from "@/lib/demo-circle";
export const metadata = { title: "Today · Demo circle" };
const tasks: {
  author: CrewId;
  title: string;
  slug?: string;
  status: string;
}[] = [
  {
    author: "sam",
    title: "Physics problem set",
    slug: pendingProof,
    status: "In review",
  },
  {
    author: "sam",
    title: "Chemistry notes",
    slug: "chemistry-notes",
    status: "Done",
  },
  {
    author: "tess",
    title: "Read chapter 6",
    slug: "chapter-six",
    status: "Done",
  },
  { author: "june", title: "Practice guitar", status: "Up next" },
  { author: "eli", title: "Return the projector key", status: "Up next" },
];
export default function DemoToday() {
  return (
    <div className="demo-columns">
      <section>
        <div className="demo-section-heading">
          <h1>Today</h1>
          <p>Fri, Dec 11, 2026</p>
        </div>
        <div className="demo-task-list">
          <h2>Circle tasks</h2>
          {tasks.map((task) => (
            <div key={task.title} className="demo-task">
              <CrewAvatar id={task.author} />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground">
                  {crew[task.author].name}
                </p>
                {task.slug ? (
                  <Link
                    href={`/demo/posts/${task.slug}`}
                    className="font-semibold"
                  >
                    {task.title}
                  </Link>
                ) : (
                  <p className="font-semibold">{task.title}</p>
                )}
              </div>
              {task.slug === pendingProof ? (
                <DemoReviewStatus />
              ) : (
                <span className="demo-meta">{task.status}</span>
              )}
            </div>
          ))}
          <DemoReviewLink href={`/demo/posts/${pendingProof}`} />
        </div>
        <div className="demo-task-list">
          <h2>
            <Flame size={18} /> Streak milestones
          </h2>
          {[
            ["A little reading, every day", "Tess · 7 days", "chapter-six"],
            [
              "Ten minutes before plugging in",
              "June · 10 days",
              "metronome-friend",
            ],
            ["Seven bad drawings", "Tess · 7 days", "bad-drawings"],
          ].map(([title, meta, slug]) => (
            <Link
              className="demo-task justify-between"
              href={`/demo/posts/${slug}`}
              key={slug}
            >
              <strong>{title}</strong>
              <span className="demo-meta">{meta}</span>
            </Link>
          ))}
        </div>
      </section>
      <DemoSidebar />
    </div>
  );
}
