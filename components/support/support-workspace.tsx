"use client";
import { ArrowLeft, Check, Flag, Inbox, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { SupportNew } from "@/components/support/support-new";
import { SupportThreadView } from "@/components/support/support-thread";
import { useViewerTimeZone } from "@/components/time-zone-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  supportFetch,
  supportMutation,
  useSupportDraft,
} from "@/lib/support-client";
import {
  type SupportList,
  supportCategoryLabels,
  supportChangedEvent,
} from "@/lib/support-types";
import { cn } from "@/lib/utils";
import { watchRealtime } from "@/lib/watch-realtime";

const categories = [
  { value: "all", label: "All types" },
  ...Object.entries(supportCategoryLabels).map(([value, label]) => ({
    value,
    label,
  })),
];
function Filter({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label={label} className="min-w-0 flex-1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
function BulkReply({
  ids,
  viewerId,
  onDone,
  onCancel,
}: {
  ids: string[];
  viewerId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft, loaded] = useSupportDraft(
    `pb:support:${viewerId}:bulk:${[...ids].sort().join(",")}`,
    { body: "", resolve: false, clientId: "", attempt: "" },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const attempt = JSON.stringify([draft.body, draft.resolve]);
    const clientId =
      draft.clientId && draft.attempt === attempt
        ? draft.clientId
        : crypto.randomUUID();
    setDraft((value) => ({ ...value, clientId, attempt }));
    setBusy(true);
    setError("");
    try {
      await supportMutation("/api/superadmin/support", {
        ids,
        message: { clientId, body: draft.body, resolve: draft.resolve },
      });
      setDraft({ body: "", resolve: false, clientId: "", attempt: "" });
      onDone();
    } catch (cause) {
      setError(
        `${cause instanceof Error ? cause.message : "Couldn't finish sending."} Retrying will skip conversations that already received this reply.`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="support-new">
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={onCancel}
        disabled={busy}
      >
        <ArrowLeft data-icon="inline-start" />
        Back to inbox
      </Button>
      <h2 className="text-xl font-semibold">
        Reply to {ids.length} conversations
      </h2>
      <p className="text-sm text-muted-foreground">
        Each person receives a private reply in their own conversation. They
        won't see the other recipients.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor={id}>Your reply</FieldLabel>
          <Textarea
            id={id}
            rows={6}
            required
            maxLength={8000}
            value={draft.body}
            disabled={busy || !loaded}
            onChange={(event) =>
              setDraft((value) => ({ ...value, body: event.target.value }))
            }
          />
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-resolve`}
            checked={draft.resolve}
            disabled={busy}
            onCheckedChange={(resolve) =>
              setDraft((value) => ({ ...value, resolve: Boolean(resolve) }))
            }
          />
          <FieldLabel htmlFor={`${id}-resolve`}>
            Resolve these conversations after replying
          </FieldLabel>
        </Field>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button
          type="submit"
          disabled={busy || !loaded || !draft.body.trim()}
          className="self-start"
        >
          <Send data-icon="inline-start" />
          {busy ? "Sending…" : `Send to ${ids.length} conversations`}
        </Button>
      </form>
    </section>
  );
}

export function SupportWorkspace({
  viewerId,
  admin = false,
  initialList,
}: {
  viewerId: string;
  admin?: boolean;
  initialList: SupportList;
}) {
  const timeZone = useViewerTimeZone();
  const router = useRouter();
  const search = useSearchParams();
  const id = useId();
  const threadId = search.get("thread");
  const base = admin ? "/superadmin/feedback" : "/help";
  const endpoint = admin ? "/api/superadmin/support" : "/api/support";
  const [list, setList] = useState(initialList);
  const [filter, setFilter] = useState(admin ? "needs-reply" : "all");
  const [category, setCategory] = useState("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(q);
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry restarts a failed read
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      filter,
      q: query,
      page: String(page),
    });
    if (category !== "all") params.set("category", category);
    const live = watchRealtime(
      async () => {
        try {
          const value = await supportFetch<SupportList>(
            `${endpoint}?${params}`,
          );
          if (active) {
            setList(value);
            setError("");
          }
        } catch (cause) {
          if (active)
            setError(
              cause instanceof Error
                ? cause.message
                : "Couldn't load conversations.",
            );
          throw cause;
        }
      },
      (event) => event.type === "support",
      [supportChangedEvent],
    );
    return () => {
      active = false;
      live.dispose();
    };
  }, [endpoint, filter, category, query, page, retry]);
  const showNew =
    !admin &&
    (search.has("new") || (!threadId && initialList.items.length === 0));
  const filters = admin
    ? [
        { value: "needs-reply", label: "Needs reply" },
        { value: "open", label: "Open" },
        { value: "unread", label: "Unread" },
        { value: "resolved", label: "Resolved" },
        { value: "all", label: "All statuses" },
      ]
    : [
        { value: "all", label: "All statuses" },
        { value: "open", label: "Open" },
        { value: "unread", label: "Unread" },
        { value: "resolved", label: "Resolved" },
      ];
  return (
    <div className="support-page">
      <header className={admin ? "page-header" : "support-heading"}>
        <div className={admin ? "page-heading" : "flex min-w-0 flex-col gap-1"}>
          <h1
            className={
              admin ? "page-title" : "text-2xl font-semibold tracking-tight"
            }
          >
            {admin ? "Feedback inbox" : "Help & feedback"}
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-pretty text-muted-foreground">
            {admin
              ? "Read feedback, help users, and follow up in one place."
              : "A direct line to the people building Pickle Balls."}
          </p>
        </div>
        {admin && (
          <div className="page-actions">
            <Badge variant={list.counts.needsReply ? "default" : "secondary"}>
              {list.counts.needsReply} need a reply
            </Badge>
            <Badge variant="outline">{list.counts.open} open</Badge>
          </div>
        )}
        {!admin && (
          <Link href="/help?new=1" className={buttonVariants({ size: "sm" })}>
            <Plus data-icon="inline-start" />
            New message
          </Link>
        )}
      </header>
      <div
        className="support-workspace"
        data-panel={Boolean(threadId || showNew || bulk)}
      >
        <aside
          className="support-inbox"
          aria-label={admin ? "Feedback inbox" : "Your conversations"}
        >
          <div className="flex flex-col gap-3 border-b p-4">
            <Field>
              <FieldLabel htmlFor={`${id}-search`} className="sr-only">
                Search conversations
              </FieldLabel>
              <Input
                id={`${id}-search`}
                maxLength={160}
                placeholder={
                  admin ? "Search messages or people" : "Search your messages"
                }
                value={q}
                onChange={(event) => setQ(event.target.value)}
              />
            </Field>
            <div className="flex min-w-0 gap-2">
              <Filter
                label="Conversation status"
                value={filter}
                items={filters}
                onChange={(value) => {
                  setFilter(value);
                  setPage(0);
                }}
              />
              <Filter
                label="Conversation type"
                value={category}
                items={categories}
                onChange={(value) => {
                  setCategory(value);
                  setPage(0);
                }}
              />
            </div>
            {admin && selected.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => setBulk(true)}>
                  Reply to {selected.length} selected
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelected([]);
                    setBulk(false);
                  }}
                >
                  Clear
                </Button>
              </div>
            )}
          </div>
          {error && (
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
          )}
          <nav className="support-list" aria-label="Conversations">
            {list.items.map((item) => (
              <div
                key={item.id}
                className={cn(
                  "support-list-row",
                  threadId === item.id && !bulk && "is-active",
                )}
              >
                {admin && (
                  <Checkbox
                    className="mt-5 ml-4"
                    aria-label={`Select ${item.subject}`}
                    checked={selected.includes(item.id)}
                    disabled={
                      !selected.includes(item.id) && selected.length >= 25
                    }
                    onCheckedChange={(checked) =>
                      setSelected((value) =>
                        checked
                          ? [...new Set([...value, item.id])]
                          : value.filter((key) => key !== item.id),
                      )
                    }
                  />
                )}
                <Link
                  href={`${base}?thread=${encodeURIComponent(item.id)}`}
                  className="support-list-link"
                  aria-current={
                    threadId === item.id && !bulk ? "page" : undefined
                  }
                  onClick={() => setBulk(false)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        "line-clamp-2 wrap-anywhere",
                        item.unread ? "font-semibold" : "font-medium",
                      )}
                    >
                      {item.subject}
                    </span>
                    {item.unread && (
                      <Badge className="shrink-0" variant="secondary">
                        New
                      </Badge>
                    )}
                  </div>
                  {admin && (
                    <span className="text-xs text-muted-foreground">
                      {item.user.name}
                    </span>
                  )}
                  <p className="line-clamp-2 text-xs text-muted-foreground wrap-anywhere">
                    {item.preview}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{supportCategoryLabels[item.category]}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={item.lastMessageAt}>
                      {new Date(item.lastMessageAt).toLocaleDateString(
                        "en-US",
                        {
                          month: "short",
                          day: "numeric",
                          timeZone,
                        },
                      )}
                    </time>
                    {item.priority && (
                      <Flag className="size-3" aria-label="Priority" />
                    )}
                    {item.status === "RESOLVED" && (
                      <Check className="size-3" aria-label="Resolved" />
                    )}
                  </div>
                </Link>
              </div>
            ))}
            {!list.items.length && (
              <Empty className="border-0">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Inbox />
                  </EmptyMedia>
                  <EmptyTitle>
                    {query || category !== "all"
                      ? "No matching conversations"
                      : admin && filter === "needs-reply"
                        ? "You're caught up"
                        : "No conversations here yet"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {query || category !== "all"
                      ? "Try another search or conversation type."
                      : admin
                        ? filter === "needs-reply"
                          ? "No replies waiting. New messages appear here automatically."
                          : "Conversations with this status will appear here."
                        : "Send a message whenever you need a hand or have an idea."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </nav>
          {(page > 0 || list.hasMore) && (
            <div className="flex items-center justify-between gap-2 border-t p-3">
              <Button
                size="sm"
                variant="ghost"
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {page + 1}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={!list.hasMore}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </aside>
        <div className="support-detail">
          {bulk && selected.length ? (
            <BulkReply
              key={[...selected].sort().join(",")}
              ids={selected}
              viewerId={viewerId}
              onDone={() => {
                setSelected([]);
                setBulk(false);
                router.push(base);
              }}
              onCancel={() => setBulk(false)}
            />
          ) : threadId ? (
            <SupportThreadView
              key={`${admin}:${threadId}`}
              threadId={threadId}
              viewerId={viewerId}
              admin={admin}
            />
          ) : admin ? (
            <Empty className="m-auto w-full max-w-md flex-none border-0">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Inbox />
                </EmptyMedia>
                <EmptyTitle>Select a conversation</EmptyTitle>
                <EmptyDescription>
                  Read the details, send a reply, or leave a private note.
                  Select multiple conversations to reply to them together.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <Link
                href={base}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "support-back self-start m-3",
                )}
              >
                <ArrowLeft />
                Your conversations
              </Link>
              <SupportNew viewerId={viewerId} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
