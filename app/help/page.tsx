import { PostHogSupport } from "@/components/support/posthog-support";
import { getPageSession } from "@/lib/request";
export default async function HelpPage() {
  const session = await getPageSession();
  return <PostHogSupport signedIn={Boolean(session)} />;
}
