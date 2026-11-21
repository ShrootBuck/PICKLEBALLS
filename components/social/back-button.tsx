"use client";
import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSocial } from "@/components/social/social-provider";
import { Button } from "@/components/ui/button";

// Opened from a link or notification, there is no in-app page to return to.
function parentPath(pathname: string) {
  const section = pathname.split("/")[1];
  if (section === "posts") return "/feed";
  return section ? `/${section}` : "/";
}

export function BackButton() {
  const router = useRouter();
  const { scrolls } = useSocial();
  const pathname = usePathname();
  const routeKey = `${pathname}?${useSearchParams().toString()}`;
  function goBack() {
    const fromFeed = document.referrer && new URL(document.referrer);
    if (
      [...scrolls.keys()].some((key) => key !== routeKey) ||
      (history.length > 1 &&
        fromFeed &&
        fromFeed.origin === location.origin &&
        fromFeed.pathname === "/feed")
    ) {
      router.back();
    } else {
      router.push(parentPath(pathname));
    }
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 self-start"
      onClick={goBack}
    >
      <ArrowLeft data-icon="inline-start" /> Back
    </Button>
  );
}
