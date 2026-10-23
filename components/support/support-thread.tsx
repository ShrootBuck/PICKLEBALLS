"use client";
import {
  ArrowLeft,
  Check,
  Flag,
  LockKeyhole,
  RotateCcw,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  SupportAttachments,
  SupportMessageAttachments,
} from "@/components/support/support-attachments";
import { useViewerTimeZone } from "@/components/time-zone-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  supportFetch,
  supportMutation,
  useSupportDraft,
} from "@/lib/support-client";
import { reconcileSupportHistory } from "@/lib/support-history";
import {
  type SupportAttachment,
  supportCategoryLabels,
  supportChangedEvent,
  supportContextEntries,
  type SupportThread as Thread,
} from "@/lib/support-types";
import { cn } from "@/lib/utils";
import { watchRealtime } from "@/lib/watch-realtime";

const quickReplies = [
  {
    label: "Thank you",
    body: "Thanks for sharing this! I've read your feedback and will keep it in mind as I work on Pickle Balls.",
  },
  {
    label: "More details",
    body: "Thanks for reporting this. Could you share the steps that led to it and what you expected to happen? A screenshot would help too.",
  },
  {
    label: "Check the fix",
    body: "I've shipped a fix for this. Could you try it again and let me know whether it works for you now?",
  },
];

function ReplyComposer({
  endpoint,
  threadId,
  viewerId,
  admin,
  internal,
  resolved,
}: {
  endpoint: string;
  threadId: string;
  viewerId: string;
  admin: boolean;
  internal: boolean;
  resolved: boolean;
}) {
  const id = useId();
  const [draft, setDraft, loaded] = useSupportDraft(
    `pb:support:${viewerId}:${threadId}:${internal ? "note" : "reply"}`,
    { body: "", files: [] as SupportAttachment[], clientId: "", attempt: "" },
  );
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  async function send(resolve = false) {
    if (busy || uploading || (!draft.body.trim() && !draft.files.length))
      return;
    const attempt = JSON.stringify([
      draft.body,
      draft.files.map((file) => file.id),
      internal,
      resolve,
    ]);
    const clientId =
      draft.clientId && draft.attempt === attempt
        ? draft.clientId
        : crypto.randomUUID();
    setDraft((value) => ({ ...value, clientId, attempt }));
    setBusy(true);
    setError("");
    try {
      await supportMutation(`${endpoint}/${threadId}`, {
        clientId,
        body: draft.body,
        attachmentIds: draft.files.map((file) => file.id),
        internal,
        resolve,
      });
      setDraft({ body: "", files: [], clientId: "", attempt: "" });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't send. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {admin && !internal && (
        <fieldset
          className="flex flex-wrap items-center gap-1"
          aria-label="Quick replies"
        >
          <span className="mr-1 text-xs text-muted-foreground">
            Quick replies
          </span>
          {quickReplies.map((reply) => (
            <Button
              key={reply.label}
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || !loaded}
              onClick={() =>
                setDraft((value) => ({
                  ...value,
                  body: value.body
                    ? `${value.body}\n\n${reply.body}`
                    : reply.body,
                }))
              }
            >
              {reply.label}
            </Button>
          ))}
        </fieldset>
      )}
      <Field>
        <FieldLabel htmlFor={id}>
          {internal ? "Internal note" : "Your reply"}
        </FieldLabel>
        <Textarea
          id={id}
          rows={3}
          maxLength={8000}
          value={draft.body}
          disabled={busy || !loaded}
          placeholder={
            internal
              ? "Only visible to the team."
              : resolved
                ? "Reply to reopen this conversation."
                : "Write a reply…"
          }
          onChange={(event) =>
            setDraft((value) => ({ ...value, body: event.target.value }))
          }
        />
      </Field>
      {!internal && (
        <SupportAttachments
          files={draft.files}
          onChange={(files) => setDraft((value) => ({ ...value, files }))}
          disabled={busy || !loaded}
          onUploading={setUploading}
        />
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={
            busy ||
            uploading ||
            !loaded ||
            (!draft.body.trim() && !draft.files.length)
          }
        >
          {internal ? (
            <LockKeyhole data-icon="inline-start" />
          ) : (
            <Send data-icon="inline-start" />
          )}
          {busy ? "Sending…" : internal ? "Add note" : "Send reply"}
        </Button>
        {admin && !internal && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              busy ||
              uploading ||
              !loaded ||
              (!draft.body.trim() && !draft.files.length)
            }
            onClick={() => void send(true)}
          >
            Reply & resolve
          </Button>
        )}
      </div>
    </form>
  );
}

export function SupportThreadView({
  threadId,
  viewerId,
  admin,
}: {
  threadId: string;
  viewerId: string;
  admin: boolean;
}) {
  const timeZone = useViewerTimeZone();
  const endpoint = admin ? "/api/superadmin/support" : "/api/support";
  const base = admin ? "/superadmin/feedback" : "/help";
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [acting, setActing] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [internal, setInternal] = useState(false);
  const [retry, setRetry] = useState(0);
  const readThrough = useRef(-1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry restarts a failed subscription
  useEffect(() => {
    let active = true;
    const live = watchRealtime(
      async () => {
        try {
          const value = await supportFetch<Thread>(`${endpoint}/${threadId}`);
          if (!active) return;
          setThread((previous) => reconcileSupportHistory(previous, value));
          setError("");
          if (
            value.unread &&
            readThrough.current < value.sequence &&
            document.visibilityState !== "hidden"
          ) {
            await supportMutation(
              `${endpoint}/${threadId}`,
              { action: "read", through: value.sequence },
              "PATCH",
            );
            readThrough.current = value.sequence;
          }
        } catch (cause) {
          if (active)
            setError(
              cause instanceof Error
                ? cause.message
                : "Couldn't load this conversation.",
            );
          throw cause;
        }
      },
      (event) =>
        event.type === "support" &&
        (!event.threadId || event.threadId === threadId),
      [supportChangedEvent],
    );
    return () => {
      active = false;
      live.dispose();
    };
  }, [threadId, endpoint, retry]);
  async function change(action: unknown) {
    setActing(true);
    setActionError("");
    try {
      await supportMutation(`${endpoint}/${threadId}`, action, "PATCH");
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Couldn't save this change.",
      );
    } finally {
      setActing(false);
    }
  }
  async function earlier() {
    if (!thread || loadingEarlier) return;
    const before = thread.messages[0]?.sequence;
    if (!before) return;
    setLoadingEarlier(true);
    try {
      const value = await supportFetch<Thread>(
        `${endpoint}/${threadId}?before=${before}`,
      );
      setThread((current) => {
        if (!current || current.messages[0]?.sequence !== before)
          return current;
        const messages = new Map(
          [...value.messages, ...current.messages].map((message) => [
            message.id,
            message,
          ]),
        );
        return {
          ...current,
          messages: [...messages.values()].sort(
            (a, b) => a.sequence - b.sequence,
          ),
          hasEarlier: value.hasEarlier,
        };
      });
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : "Couldn't load earlier messages.",
      );
    } finally {
      setLoadingEarlier(false);
    }
  }
  if (!thread)
    return (
      <div className="flex flex-col gap-4 p-5">
        <Link
          href={base}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowLeft /> Back to conversations
        </Link>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {error}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-24 w-full" />
          </>
        )}
      </div>
    );
  return (
    <section className="support-thread" aria-label="Conversation">
      <header className="support-thread-header">
        <Link
          href={base}
          aria-label="Back to conversations"
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon-sm" }),
            "support-back",
          )}
        >
          <ArrowLeft />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-base font-semibold wrap-anywhere">
            {thread.subject}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{admin ? thread.user.name : "Pickle Balls team"}</span>
            <Badge variant="outline">
              {supportCategoryLabels[thread.category]}
            </Badge>
            <Badge variant="secondary">
              {thread.status === "RESOLVED" ? "Resolved" : "Open"}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {admin && (
            <Button
              variant={thread.priority ? "secondary" : "ghost"}
              size="icon-sm"
              disabled={acting}
              aria-label={
                thread.priority ? "Remove priority" : "Mark as priority"
              }
              aria-pressed={thread.priority}
              onClick={() =>
                void change({ action: "priority", priority: !thread.priority })
              }
            >
              <Flag />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={acting}
            onClick={() =>
              void change({
                action: "status",
                status: thread.status === "OPEN" ? "RESOLVED" : "OPEN",
                clientId: crypto.randomUUID(),
              })
            }
          >
            {thread.status === "OPEN" ? (
              <Check data-icon="inline-start" />
            ) : (
              <RotateCcw data-icon="inline-start" />
            )}
            <span>{thread.status === "OPEN" ? "Resolve" : "Reopen"}</span>
          </Button>
        </div>
      </header>
      {(error || actionError) && (
        <Alert variant="destructive">
          <AlertDescription>{actionError || error}</AlertDescription>
        </Alert>
      )}
      <div className="min-h-0 flex-1">
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller>
            <MessageScrollerViewport aria-label="Conversation messages">
              <MessageScrollerContent className="gap-5 p-4 sm:p-6">
                {thread.hasEarlier && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={loadingEarlier}
                    onClick={() => void earlier()}
                  >
                    {loadingEarlier ? "Loading…" : "Load earlier messages"}
                  </Button>
                )}
                {thread.messages.map((message) => (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    {message.system ? (
                      <Marker variant="separator">
                        <MarkerContent>{message.body}</MarkerContent>
                      </Marker>
                    ) : (
                      <Message
                        align={
                          message.author?.id === viewerId ? "end" : "start"
                        }
                      >
                        <MessageContent>
                          <MessageHeader>
                            {message.internal ? "Internal note · " : ""}
                            {message.author?.id === viewerId
                              ? "You"
                              : message.author?.name || "Team member"}
                            {message.staff && !message.internal
                              ? " · Team"
                              : ""}
                          </MessageHeader>
                          <Bubble
                            variant={
                              message.internal
                                ? "outline"
                                : message.author?.id === viewerId
                                  ? "secondary"
                                  : "muted"
                            }
                          >
                            <BubbleContent>
                              <p className="whitespace-pre-wrap wrap-anywhere">
                                {message.body}
                              </p>
                            </BubbleContent>
                          </Bubble>
                          <SupportMessageAttachments
                            files={message.attachments}
                          />
                          <MessageFooter>
                            <time dateTime={message.createdAt}>
                              {new Date(message.createdAt).toLocaleString(
                                undefined,
                                {
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                  timeZone,
                                },
                              )}
                            </time>
                          </MessageFooter>
                        </MessageContent>
                      </Message>
                    )}
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>
      <footer className="support-composer">
        {thread.context && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Shared details</summary>
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-all">
              {supportContextEntries(thread.context).map(({ label, value }) => (
                <div key={label} className="contents">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
              {thread.release && (
                <>
                  <dt>Version</dt>
                  <dd>{thread.release.slice(0, 12)}</dd>
                </>
              )}
            </dl>
          </details>
        )}
        {admin && (
          <ToggleGroup
            value={[internal ? "note" : "reply"]}
            onValueChange={(values) => {
              if (values[0]) setInternal(values[0] === "note");
            }}
            size="sm"
            aria-label="Reply visibility"
          >
            <ToggleGroupItem value="reply">Reply to user</ToggleGroupItem>
            <ToggleGroupItem value="note">
              <LockKeyhole /> Internal note
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <ReplyComposer
          key={`${threadId}:${internal}`}
          endpoint={endpoint}
          threadId={threadId}
          viewerId={viewerId}
          admin={admin}
          internal={internal}
          resolved={thread.status === "RESOLVED"}
        />
      </footer>
    </section>
  );
}
