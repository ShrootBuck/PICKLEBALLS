import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <section
      className="flex flex-col gap-5"
      aria-busy="true"
      aria-label="Loading admin console"
    >
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-64 w-full rounded-lg" />
    </section>
  );
}
