"use client";

import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { PendingMediaPosts } from "@/components/media/pending-media-posts";
import type {
  ComposerDraft,
  ComposerRequest,
} from "@/components/social/social-composer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type {
  FeedPage,
  FeedPost,
  SocialAuthor,
  SocialRecurringTask,
  SocialTask,
} from "@/lib/social-types";
import { postKey } from "@/lib/social-types";
import { useDeploymentBlocker } from "@/lib/use-deployment-blocker";

const SocialComposer = lazy(() =>
  import("@/components/social/social-composer").then((module) => ({
    default: module.SocialComposer,
  })),
);
function OverlayLoading({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent finalFocus={false}>
        <DialogHeader>
          <DialogTitle>Opening…</DialogTitle>
        </DialogHeader>
        <output className="flex items-center gap-2 py-6">
          <Spinner />
          Loading
        </output>
      </DialogContent>
    </Dialog>
  );
}

type SocialContext = {
  viewer: SocialAuthor;
  circleId: string;
  day: string;
  tasks: SocialTask[];
  recurringTasks: SocialRecurringTask[];
  // The viewer is the circle's only member: nobody else can review proof.
  solo: boolean;
  owner: boolean;
  postRevision: number;
  openComposer: (request?: ComposerRequest) => void;
  feeds: Map<string, FeedPage & { serverSignature: string }>;
  scrolls: Map<string, number>;
  removePost: (post: FeedPost) => void;
  patchPost: (
    post: Pick<FeedPost, "kind" | "id">,
    patch: Partial<FeedPost>,
  ) => void;
};
const Context = createContext<SocialContext | null>(null);

export function SocialProvider({
  viewer,
  circleId,
  day,
  tasks,
  recurringTasks,
  solo = false,
  owner = false,
  children,
}: {
  viewer: SocialAuthor;
  circleId: string;
  day: string;
  tasks: SocialTask[];
  recurringTasks: SocialRecurringTask[];
  solo?: boolean;
  owner?: boolean;
  children: ReactNode;
}) {
  const [composer, setComposer] = useState<ComposerRequest | null>(null);
  const [composerDay, setComposerDay] = useState(day);
  const [postRevision, setPostRevision] = useState(0);
  const drafts = useRef(new Map<string, ComposerDraft>());
  const unsavedDrafts = useRef(new Set<string>());
  const [hasUnsavedDrafts, setHasUnsavedDrafts] = useState(false);
  useDeploymentBlocker(hasUnsavedDrafts);
  // Midnight updates the dashboard without remounting an unfinished form.
  const draftKey = `${composerDay}:${composer?.mode}:${composer?.task?.id ?? composer?.repeat?.id ?? "new"}`;
  const feeds = useRef(
    new Map<string, FeedPage & { serverSignature: string }>(),
  );
  const scrolls = useRef(new Map<string, number>());
  const patchPost = useCallback(
    (post: Pick<FeedPost, "kind" | "id">, patch: Partial<FeedPost>) => {
      for (const [key, page] of feeds.current) {
        feeds.current.set(key, {
          ...page,
          items: page.items
            .map((item) =>
              postKey(item) === postKey(post)
                ? ({ ...item, ...patch } as FeedPost)
                : item,
            )
            .filter(
              (item) =>
                (key !== "!review" || item.canReview) &&
                (key !== "!timeline" || !item.canReview),
            ),
        });
      }
      setPostRevision((value) => value + 1);
    },
    [],
  );
  const removePost = useCallback((post: FeedPost) => {
    for (const [key, page] of feeds.current) {
      feeds.current.set(key, {
        ...page,
        items: page.items.filter(
          (item) =>
            postKey(item) !== postKey(post) &&
            !(
              item.kind === "proof" &&
              post.kind === "proof" &&
              item.commitmentId === post.commitmentId
            ),
        ),
      });
    }
    setPostRevision((value) => value + 1);
  }, []);
  return (
    <Context
      value={{
        viewer,
        circleId,
        day,
        tasks,
        recurringTasks,
        solo,
        owner,
        postRevision,
        feeds: feeds.current,
        scrolls: scrolls.current,
        patchPost,
        removePost,
        openComposer: (request = { mode: "choose" }) => {
          setComposerDay(day);
          setComposer(request);
        },
      }}
    >
      <PendingMediaPosts key={circleId} circleId={circleId} />
      {children}
      {composer && (
        <Suspense
          fallback={<OverlayLoading onClose={() => setComposer(null)} />}
        >
          <SocialComposer
            draftKey={draftKey}
            request={composer}
            draft={drafts.current.get(draftKey)}
            onSaveDraft={(draft) => {
              drafts.current.set(draftKey, draft);
              const unsaved =
                composer.mode === "task"
                  ? draft.title !==
                      (composer.repeat?.title ?? composer.task?.title ?? "") ||
                    draft.weekdays.join() !==
                      (composer.repeat?.weekdays ?? []).join()
                  : !!(draft.files.length || draft.note);
              if (unsaved) unsavedDrafts.current.add(draftKey);
              else unsavedDrafts.current.delete(draftKey);
              setHasUnsavedDrafts(unsavedDrafts.current.size > 0);
            }}
            onDiscardDraft={() => {
              drafts.current.delete(draftKey);
              unsavedDrafts.current.delete(draftKey);
              setHasUnsavedDrafts(unsavedDrafts.current.size > 0);
            }}
            onRequestChange={setComposer}
            tasks={tasks}
            circleId={circleId}
            day={day}
            onClose={() => setComposer(null)}
          />
        </Suspense>
      )}
    </Context>
  );
}

export function useSocial() {
  const value = useContext(Context);
  if (!value) throw new Error("Social components need SocialProvider.");
  return value;
}
