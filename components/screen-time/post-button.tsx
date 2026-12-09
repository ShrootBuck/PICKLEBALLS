"use client";

import type { ReactNode } from "react";
import { useSocial } from "@/components/social/social-provider";
import { Button } from "@/components/ui/button";

// Screen time is posted from the composer, like every other post.
export function PostScreenTimeButton({
  average,
  variant,
  size,
  className,
  children,
}: {
  average: number | null;
  variant?: "default" | "outline";
  size?: "default" | "xs" | "lg";
  className?: string;
  children: ReactNode;
}) {
  const { openComposer } = useSocial();
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      onClick={() =>
        openComposer({ mode: "screen-time", screenTimeAverage: average })
      }
    >
      {children}
    </Button>
  );
}
