"use client";

import { TriangleAlert } from "lucide-react";
import { ReportProblemLink } from "@/components/support/report-problem-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="flex min-h-full items-center justify-center p-4 sm:p-6">
      <div className="flex w-full max-w-md flex-col gap-4">
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>App crashed.</AlertTitle>
          <AlertDescription>
            {error.message || "Unexpected error. Try again."}
          </AlertDescription>
        </Alert>
        <Button onClick={retry}>Try again</Button>
        <ReportProblemLink errorId={error.digest} />
      </div>
    </div>
  );
}
