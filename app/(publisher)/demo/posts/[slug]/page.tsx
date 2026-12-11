import { notFound } from "next/navigation";
import {
  DemoBack,
  DemoPostCard,
  DemoSidebar,
} from "@/components/demo/demo-circle";
import { demoPosts, weekFor } from "@/lib/demo-circle";

type Props = { params: Promise<{ slug: string }> };
async function findPost(params: Props["params"]) {
  const { slug } = await params;
  return demoPosts.find((post) => post.slug === slug) ?? notFound();
}
export async function generateMetadata({ params }: Props) {
  const post = await findPost(params);
  return { title: `${post.title} · Demo circle`, description: post.body };
}
export default async function PostPage({ params }: Props) {
  const post = await findPost(params);
  return (
    <div className="demo-columns">
      <div className="demo-timeline">
        <DemoBack post={post} />
        <DemoPostCard post={post} detail />
      </div>
      <DemoSidebar start={weekFor(post.date).start} />
    </div>
  );
}
