import { PageHeader } from "@/components/layout/page-header";
import { Safety } from "@/components/settings/safety";
import { safetyState } from "@/lib/moderation";
import { moderationKinds } from "@/lib/moderation-types";
import { requirePageMembership } from "@/lib/request";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; id?: string }>;
}) {
  const { session, membership } = await requirePageMembership();
  const query = await searchParams;
  const state = await safetyState(
    session.user.id,
    membership.circleId,
    membership.role === "OWNER",
  );
  return (
    <>
      <PageHeader title="Safety & moderation" />
      <Safety
        initial={state}
        kind={moderationKinds.find((k) => k === query.kind)}
        id={query.id}
      />
    </>
  );
}
