"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { ReportProblemLink } from "@/components/support/report-problem-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { captureClientException } from "@/lib/analytics/client";
import { checkDeployment, deploymentPending } from "@/lib/deployment-client";

export function RecoverableError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    captureClientException(error, { boundary: "route", digest: error.digest });
  }, [error]);
  useEffect(() => {
    // Survives boundary remounts. Persistent errors never retry indefinitely.
    const key = `pb:render-retry:${location.pathname}`;
    let attempts = 3;
    try {
      const previous = JSON.parse(sessionStorage.getItem(key) ?? "null");
      attempts =
        previous && Date.now() - previous.at < 60_000 ? previous.attempts : 0;
      if (attempts < 3)
        sessionStorage.setItem(
          key,
          JSON.stringify({ at: Date.now(), attempts: attempts + 1 }),
        );
    } catch {
      /* Manual retry still works without storage. */
    }
    if (attempts >= 3) return;
    const timer = setTimeout(
      () => {
        void checkDeployment()
          .then(() => {
            if (!deploymentPending()) retry();
          })
          .catch(() => retry());
      },
      1000 * 2 ** attempts,
    );
    return () => clearTimeout(timer);
  }, [retry]);
  return (
    <div className="flex flex-col gap-4 py-8">
      <Alert>
        <TriangleAlert />
        <AlertTitle>Couldn't load this page</AlertTitle>
        <AlertDescription>
          Your connection may have been interrupted. Try again in a moment.
        </AlertDescription>
      </Alert>
      <Button
        onClick={() => {
          if (deploymentPending()) window.location.reload();
          else retry();
        }}
        variant="outline"
        className="self-start"
      >
        Try again
      </Button>
      <ReportProblemLink errorId={error.digest} />
    </div>
  );
}
