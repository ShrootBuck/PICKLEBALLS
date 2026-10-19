"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
export function ReportProblemLink({ errorId }: { errorId?: string }) {
  const pathname = usePathname();
  const query = new URLSearchParams({
    new: "1",
    category: "BUG",
    from: pathname,
  });
  if (errorId && /^[a-zA-Z0-9_-]{1,100}$/.test(errorId))
    query.set("errorId", errorId);
  return (
    <Link
      href={`/help?${query}`}
      className={buttonVariants({ variant: "ghost" })}
    >
      Report this problem
    </Link>
  );
}
