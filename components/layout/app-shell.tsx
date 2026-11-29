"use client";

import { usePathname, useSearchParams } from "next/navigation";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import {
  AppSidebar,
  MobileMenu,
  MobileTabBar,
  type NavCounts,
  SectionTabs,
} from "@/components/layout/app-nav";
import {
  CircleSwitcher,
  type ShellCircle,
} from "@/components/layout/circle-switcher";
import { RealtimeNotice } from "@/components/layout/realtime-provider";
import { TodayPanel } from "@/components/layout/today-panel";
import { PendingMediaPosts } from "@/components/media/pending-media-posts";
import { useSocial } from "@/components/social/social-provider";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  activeNavItem,
  navItems,
  navSectionOf,
  navSections,
  pageLayout,
  visibleNavItems,
} from "@/lib/app-nav";
import { cn } from "@/lib/utils";

export function AppShell({
  circles,
  pendingVerdicts,
  superAdmin,
  bell,
  screenTimeReminder,
  children,
}: {
  circles: ShellCircle[];
  pendingVerdicts: number;
  superAdmin: boolean;
  bell: ReactNode;
  screenTimeReminder: ReactNode;
  children: ReactNode;
}) {
  const { viewer, circleId, scrolls } = useSocial();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const routeKey = `${pathname}?${query}`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const navigating = useRef(false);
  const owner = circles.find((item) => item.id === circleId)?.role === "OWNER";
  const items = useMemo(
    () => visibleNavItems({ owner, superAdmin }),
    [owner, superAdmin],
  );
  const active = activeNavItem(pathname, searchParams);
  const section = navSectionOf(active);
  const layout = pageLayout(active, pathname);
  const counts: NavCounts = { verdicts: pendingVerdicts };
  const activeItem = navItems.find((item) => item.id === active);
  const sectionLabel = navSections.find((item) => item.id === section)?.label;

  const feedPositionKey = `pb:feed-position:${viewer.id}:${circleId}`;
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    // The feed has its own document. Restore its history entry even when the
    // browser discarded that document and its in-memory scroll map.
    let saved: { top: number; post?: string; offset: number } | null = null;
    if (pathname === "/feed") {
      try {
        const nav = performance.getEntriesByType("navigation")[0] as
          | PerformanceNavigationTiming
          | undefined;
        // Read without removing: this effect can run again for the same
        // document (React re-runs effects in development), and the next
        // pagehide replaces the entry anyway.
        if (nav?.type === "back_forward" || nav?.type === "reload")
          saved = JSON.parse(sessionStorage.getItem(feedPositionKey) ?? "null");
      } catch {
        /* The browser can disable session storage. */
      }
    }
    const target = scrolls.get(routeKey) ?? saved?.top ?? 0;
    navigating.current = true;
    const observer = new ResizeObserver(restore);
    const mutations = new MutationObserver(restore);
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const input = new AbortController();
    function finish() {
      clearTimeout(settleTimer);
      navigating.current = false;
      observer.disconnect();
      mutations.disconnect();
      input.abort();
    }
    function restore() {
      if (!node) return;
      // A route's loading skeleton must not clamp and overwrite the feed position.
      const hash = window.location.hash.slice(1);
      if ((target > 0 || hash) && node.querySelector('[aria-busy="true"]'))
        return;
      const anchor = hash ? document.getElementById(hash) : null;
      const post =
        saved?.post &&
        node.querySelector<HTMLElement>(
          `[data-post-key="${CSS.escape(saved.post)}"]`,
        );
      if (anchor && node.contains(anchor))
        // Keep the outer app frame and its persistent controls in place.
        node.scrollTop +=
          anchor.getBoundingClientRect().top - node.getBoundingClientRect().top;
      else if (post && saved)
        node.scrollTop +=
          post.getBoundingClientRect().top -
          node.getBoundingClientRect().top -
          saved.offset;
      else node.scrollTop = target;
      if (
        !post &&
        node.scrollTop + 1 < target &&
        node.querySelector("[data-feed-has-more=true]")
      )
        return;
      // A responsive creative or proof image may resize above the reader after hydration.
      if (saved?.post) settleTimer ??= setTimeout(finish, 3000);
      else finish();
    }
    if (saved?.post) {
      for (const event of ["wheel", "touchstart", "pointerdown", "keydown"])
        window.addEventListener(event, finish, {
          passive: true,
          signal: input.signal,
        });
    }
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    mutations.observe(node, { childList: true, subtree: true });
    restore();
    return finish;
  }, [pathname, routeKey, scrolls, feedPositionKey]);
  useEffect(() => {
    if (pathname !== "/feed") return;
    function saveFeedPosition() {
      const node = scrollRef.current;
      if (!node) return;
      const frameTop = node.getBoundingClientRect().top;
      const post = Array.from(
        node.querySelectorAll<HTMLElement>("[data-post-key]"),
      ).find((item) => item.getBoundingClientRect().bottom > frameTop);
      try {
        sessionStorage.setItem(
          feedPositionKey,
          JSON.stringify({
            top: node.scrollTop,
            post: post?.dataset.postKey,
            offset: post ? post.getBoundingClientRect().top - frameTop : 0,
          }),
        );
      } catch {
        /* Scroll restoration is optional when storage is unavailable. */
      }
    }
    window.addEventListener("pagehide", saveFeedPosition);
    return () => window.removeEventListener("pagehide", saveFeedPosition);
  }, [pathname, feedPositionKey]);
  useEffect(() => {
    const capture = () => {
      if (!navigating.current && scrollRef.current)
        scrolls.set(routeKey, scrollRef.current.scrollTop);
      navigating.current = true;
    };
    window.addEventListener("popstate", capture);
    return () => window.removeEventListener("popstate", capture);
  }, [routeKey, scrolls]);

  function scrollToTop() {
    navigating.current = false;
    scrollRef.current?.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <div
      className="app-shell"
      data-page={active ?? undefined}
      onClickCapture={(event) => {
        const link = (event.target as Element).closest("a[href]");
        if (
          !link ||
          link.hasAttribute("download") ||
          (link.getAttribute("target") !== null &&
            link.getAttribute("target") !== "_self") ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const destination = new URL(
          link.getAttribute("href") ?? "",
          window.location.href,
        );
        if (
          destination.origin === window.location.origin &&
          `${destination.pathname}?${destination.searchParams}` !== routeKey
        ) {
          if (scrollRef.current)
            scrolls.set(routeKey, scrollRef.current.scrollTop);
          navigating.current = true;
        }
      }}
    >
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <AppSidebar
        items={items}
        active={active}
        counts={counts}
        circles={circles}
        superAdmin={superAdmin}
        onReselect={scrollToTop}
      />
      <div className="app-workspace">
        <header className="app-header">
          <MobileMenu
            items={items}
            active={active}
            counts={counts}
            onReselect={scrollToTop}
          />
          <div className="app-header-circle">
            <CircleSwitcher
              circles={circles}
              circleId={circleId}
              superAdmin={superAdmin}
              variant="header"
            />
          </div>
          <Breadcrumb className="app-breadcrumb">
            <BreadcrumbList className="flex-nowrap text-[13px]">
              {sectionLabel &&
              activeItem &&
              sectionLabel !== activeItem.label ? (
                <>
                  <BreadcrumbItem>{sectionLabel}</BreadcrumbItem>
                  <BreadcrumbSeparator>/</BreadcrumbSeparator>
                  <BreadcrumbItem>
                    <BreadcrumbPage>{activeItem.label}</BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : (
                <BreadcrumbItem>
                  <BreadcrumbPage>
                    {activeItem?.label ?? sectionLabel ?? ""}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              )}
            </BreadcrumbList>
          </Breadcrumb>
          <div className="ml-auto flex shrink-0 items-center gap-1">{bell}</div>
        </header>
        <RealtimeNotice />
        <SectionTabs
          items={items.filter((item) => item.section === section)}
          active={active}
          counts={counts}
          onReselect={scrollToTop}
        />
        <PendingMediaPosts key={circleId} circleId={circleId} />
        {screenTimeReminder}
        <div
          ref={scrollRef}
          data-slot="app-scroll"
          className="app-scroll"
          onScroll={(event) => {
            if (!navigating.current)
              scrolls.set(routeKey, event.currentTarget.scrollTop);
          }}
        >
          <div className={cn("app-columns", layout === "wide" && "is-wide")}>
            <main
              id="main"
              tabIndex={-1}
              className={cn("app-content", layout === "wide" && "is-wide")}
            >
              {children}
            </main>
            {layout === "panel" && (
              <TodayPanel pendingVerdicts={pendingVerdicts} />
            )}
          </div>
        </div>
        <MobileTabBar
          section={section}
          counts={counts}
          onReselect={scrollToTop}
        />
      </div>
    </div>
  );
}
