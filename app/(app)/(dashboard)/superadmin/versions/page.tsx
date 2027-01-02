import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import {
  AdminSearch,
  Pagination,
  Person,
  RelativeTime,
} from "@/components/super-admin/admin-ui";
import { Card, CardContent } from "@/components/ui/card";
import { requireSuperAdmin } from "@/lib/super-admin";
import {
  adminPage,
  adminQuery,
  listSessionVersions,
} from "@/lib/super-admin-data";

export const metadata: Metadata = { title: "Versions" };
const path = "/superadmin/versions";

function buildLabel(
  platform: string | null,
  version: string | null,
  build: string | null,
) {
  if (platform === "ios")
    return version && build ? `iOS ${version} (${build})` : "iOS · Unreported";
  if (platform === "web" && build)
    return `Web · ${build === "development" ? build : build.slice(0, 8)}`;
  return "Unreported";
}

export default async function Versions({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireSuperAdmin();
  const params = await searchParams;
  const query = adminQuery(params.q);
  const page = adminPage(params.page);
  const { counts, sessions, total } = await listSessionVersions(query, page);
  return (
    <>
      <PageHeader
        title="Versions"
        description="Latest reports from signed-in sessions. One person can have several sessions."
        actions={
          <AdminSearch
            action={path}
            query={query}
            placeholder="Name, email, build or update"
          />
        }
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Sessions by build and update</h2>
        <div className="flex flex-wrap gap-2">
          {counts.map(({ platform, version, build, updateId, sessions }) => {
            const label = [
              buildLabel(platform, version, build),
              updateId === "embedded" ? "Built-in" : updateId?.slice(0, 8),
            ]
              .filter(Boolean)
              .join(" · ");
            const term =
              platform === "ios"
                ? version && build
                  ? [`ios ${version} ${build}`, updateId]
                      .filter(Boolean)
                      .join(" ")
                  : "ios unreported"
                : (build ?? "no report");
            return (
              <Link
                href={
                  query === term
                    ? path
                    : `${path}?q=${encodeURIComponent(term)}`
                }
                key={term}
                className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm hover:bg-accent aria-current:border-primary"
                aria-current={query === term ? "true" : undefined}
              >
                {label}{" "}
                <span className="font-semibold tabular-nums text-primary">
                  {sessions}
                </span>
              </Link>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Earlier apps may omit the build number. Signed-out installs are
          absent. Offline sessions may show stale data.
        </p>
      </section>
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold">
            {query ? "Matching sessions" : "All sessions"} ({total})
          </h2>
          {query && (
            <Link className="text-xs text-primary" href={path}>
              Clear search
            </Link>
          )}
        </div>
        <Card className="py-0">
          <CardContent className="divide-y px-4">
            {sessions.map((s) => (
              <div
                key={`${s.rowKey}-${s.platform}`}
                className="admin-session-row grid items-center gap-3 py-4"
              >
                <Person user={s} detail={s.email} />
                <div className="min-w-0 text-sm">
                  <div className="font-medium" title={s.build ?? undefined}>
                    {buildLabel(s.platform, s.version, s.build)}
                  </div>
                  {s.platform === "ios" &&
                    (s.channel || s.updateId || s.runtime) && (
                      <details className="mt-1 text-xs text-muted-foreground">
                        <summary className="cursor-pointer">
                          {[
                            s.channel,
                            s.updateId === "embedded"
                              ? "Built-in release"
                              : s.updateId
                                ? `Update ${s.updateId.slice(0, 8)}`
                                : "Update details",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </summary>
                        <div className="mt-2 select-text break-all font-mono">
                          {s.updateId && <p>Update {s.updateId}</p>}
                          {s.runtime && <p>Runtime {s.runtime}</p>}
                        </div>
                      </details>
                    )}
                </div>
                <div className="text-xs text-muted-foreground sm:text-right">
                  <RelativeTime date={s.reportedAt} fallback="No report yet" />
                </div>
              </div>
            ))}
            {!sessions.length && (
              <p className="py-5 text-sm text-muted-foreground">
                No matching sessions.
              </p>
            )}
          </CardContent>
        </Card>
        <Pagination basePath={path} query={query} page={page} total={total} />
      </section>
    </>
  );
}
