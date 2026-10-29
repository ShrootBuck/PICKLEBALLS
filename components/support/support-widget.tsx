"use client";

import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  LifeBuoy,
  MessageCircle,
  Plus,
  RotateCw,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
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
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  getSupportApi,
  onSupportOpen,
  supportSessionVersion,
  useSupportStatus,
} from "@/lib/posthog-support-client";
import { SupportChat, type SupportMessage } from "@/lib/support-chat";
import { SupportMessageBody } from "./support-message-body";

type SupportUser = { name: string; email: string } | null;
const statusLabel = (status: string) =>
  status === "resolved" ? "Resolved" : "Open";
function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function SupportWidget({ user }: { user: SupportUser }) {
  const status = useSupportStatus();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [mobile, setMobile] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = window.matchMedia("(width < 48rem)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => onSupportOpen(() => setOpen(true)), []);
  return (
    <>
      <Button
        ref={launcher}
        className="support-launcher data-[open=true]:hidden"
        data-open={open}
        size="lg"
        onClick={() => setOpen(true)}
        aria-label={
          unread ? `Open support, ${unread} unread replies` : "Open support"
        }
      >
        <MessageCircle data-icon="inline-start" />
        <span className="hidden sm:inline">Help</span>
        {unread > 0 && (
          <Badge variant="secondary">{unread > 9 ? "9+" : unread}</Badge>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen} modal={mobile}>
        <SheetContent
          side="bottom"
          className="support-panel"
          overlayClassName="sm:hidden"
          finalFocus={launcher}
          keepMounted
        >
          <SheetHeader className="shrink-0 pr-12">
            <div className="flex items-center gap-3">
              <span className="brand-symbol" aria-hidden="true">
                p.
              </span>
              <div className="flex flex-col gap-0.5">
                <SheetTitle>Pickle Balls</SheetTitle>
                <SheetDescription>Help & feedback</SheetDescription>
              </div>
            </div>
          </SheetHeader>
          <Separator />
          {status !== "ready" && (
            <Empty className="m-4 w-auto">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {status === "loading" ? <Spinner /> : <LifeBuoy />}
                </EmptyMedia>
                <EmptyTitle>
                  {status === "loading"
                    ? "Connecting to support"
                    : "Support couldn't connect"}
                </EmptyTitle>
                <EmptyDescription>
                  {status === "loading"
                    ? "Your conversations will be ready in a moment."
                    : "Check your connection and try again. Your existing conversations will still be here."}
                </EmptyDescription>
              </EmptyHeader>
              {status === "unavailable" && (
                <Button
                  variant="outline"
                  onClick={() => window.location.reload()}
                >
                  Try again
                </Button>
              )}
            </Empty>
          )}
          {status === "ready" && (
            <ConnectedSupport
              key={supportSessionVersion()}
              user={user}
              open={open}
              onUnread={setUnread}
            />
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ConnectedSupport({
  user,
  open,
  onUnread,
}: {
  user: SupportUser;
  open: boolean;
  onUnread: (count: number) => void;
}) {
  const [chat] = useState(() => {
    const version = supportSessionVersion();
    return new SupportChat(
      getSupportApi(),
      () => version === supportSessionVersion(),
    );
  });
  const state = useSyncExternalStore(
    chat.subscribe,
    chat.getSnapshot,
    chat.getSnapshot,
  );
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [checkedDelivery, setCheckedDelivery] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const view = state.view;
  const ticketId = state.ticketId;

  useEffect(() => {
    let disposed = false;
    let polling = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (disposed || polling) return;
      polling = true;
      clearTimeout(timer);
      if (document.visibilityState === "visible") await chat.refresh(open);
      polling = false;
      if (!disposed) timer = setTimeout(poll, open ? 5000 : 30_000);
    }
    void poll();
    const wake = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [chat, open]);

  useEffect(() => {
    if (open && view === "conversation" && ticketId) void chat.refresh(true);
  }, [chat, open, view, ticketId]);
  useEffect(() => {
    onUnread(
      state.tickets.reduce((n, ticket) => n + (ticket.unread_count ?? 0), 0),
    );
  }, [state.tickets, onUnread]);
  useEffect(() => {
    if (!state.uncertain) setCheckedDelivery(false);
  }, [state.uncertain]);

  async function send() {
    await chat.send({ name, email });
    composer.current?.focus();
    await chat.refresh(open);
  }
  const locked = state.sending || state.uncertain;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {state.view !== "tickets" && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={locked}
            onClick={chat.showTickets}
          >
            <ArrowLeft data-icon="inline-start" /> Conversations
          </Button>
          {state.view === "conversation" && state.ticketId && (
            <Badge variant="secondary">{statusLabel(state.ticketStatus)}</Badge>
          )}
        </div>
      )}
      {state.error && (
        <Alert className="mx-4 mb-3 w-auto shrink-0">
          <AlertDescription>{state.error}</AlertDescription>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={state.sending}
              onClick={async () => {
                await chat.refresh(open);
                setCheckedDelivery(true);
              }}
            >
              <RotateCw data-icon="inline-start" />
              {state.uncertain ? "Check delivery" : "Try again"}
            </Button>
            {state.uncertain && checkedDelivery && (
              <Button variant="ghost" size="sm" onClick={chat.allowResend}>
                Message missing? Keep editing
              </Button>
            )}
          </div>
        </Alert>
      )}

      {state.view === "tickets" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4">
          <div className="flex flex-col gap-3 py-5">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                Hey{user?.name ? `, ${user.name.split(" ")[0]}` : " there"}.
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Something on your mind? We're all ears.
              </p>
            </div>
            <Button className="w-full" onClick={() => chat.select(null)}>
              <Plus data-icon="inline-start" /> New conversation
            </Button>
          </div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-xs font-medium text-muted-foreground">
              Your conversations
            </h3>
            {state.count > 0 && (
              <span className="text-xs text-muted-foreground">
                {state.count}
              </span>
            )}
          </div>
          {state.loading ? (
            <section
              className="flex flex-col gap-3"
              aria-label="Loading conversations"
            >
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </section>
          ) : state.tickets.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircle />
                </EmptyMedia>
                <EmptyTitle>A fresh start</EmptyTitle>
                <EmptyDescription>
                  Ask a question, report a bug, or share an idea. Your
                  conversations will appear here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {state.tickets.map((ticket) => (
                <Button
                  key={ticket.id}
                  variant="outline"
                  className="h-auto w-full justify-start gap-3 whitespace-normal px-3 py-3 text-left"
                  onClick={() => chat.select(ticket)}
                >
                  <MessageCircle data-icon="inline-start" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{statusLabel(ticket.status)}</span>
                      <time
                        dateTime={ticket.last_message_at ?? ticket.created_at}
                      >
                        {dateLabel(ticket.last_message_at ?? ticket.created_at)}
                      </time>
                    </span>
                    <span className="line-clamp-2 break-words">
                      {ticket.last_message || "Support conversation"}
                    </span>
                  </span>
                  {(ticket.unread_count ?? 0) > 0 ? (
                    <Badge>{ticket.unread_count} new</Badge>
                  ) : (
                    <ChevronRight data-icon="inline-end" />
                  )}
                </Button>
              ))}
            </div>
          )}
          {state.tickets.length < state.count && (
            <Button
              variant="ghost"
              className="mt-3"
              onClick={() => void chat.loadMore()}
            >
              Load more conversations
            </Button>
          )}
          <div className="mt-auto flex flex-col items-center gap-2 pt-6 text-center text-xs text-muted-foreground">
            <p>
              {user
                ? "Your conversations follow your account across devices."
                : "Chat as a guest, or sign in to keep your conversations across devices."}
            </p>
            {!user && (
              <Button variant="link" size="sm" onClick={chat.showRecovery}>
                Recover previous conversations
              </Button>
            )}
          </div>
        </div>
      )}

      {state.view === "recover" && (
        <form
          className="flex flex-col gap-5 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void chat.recover(email);
          }}
        >
          <div>
            <h2 className="text-lg font-semibold">Find your conversations</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter the email you used before. We'll send a link to restore your
              conversations on this browser.
            </p>
          </div>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="support-recovery-email">Email</FieldLabel>
              <Input
                id="support-recovery-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <Button type="submit" disabled={state.sending || state.recoverySent}>
            {state.sending && <Spinner />}
            {state.recoverySent ? "Link requested" : "Send recovery link"}
          </Button>
          {state.recoverySent && (
            <output className="text-sm text-muted-foreground">
              If there are conversations for that email, you'll receive a
              recovery link. Check your inbox.
            </output>
          )}
        </form>
      )}

      {state.view === "conversation" && (
        <>
          <div className="min-h-0 flex-1">
            {state.loading ? (
              <section
                className="flex flex-col gap-4 p-4"
                aria-label="Loading messages"
              >
                <Skeleton className="h-16 w-4/5" />
                <Skeleton className="h-16 w-3/5 self-end" />
              </section>
            ) : state.messages.length === 0 ? (
              <Empty className="mx-4 my-3 w-auto">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <LifeBuoy />
                  </EmptyMedia>
                  <EmptyTitle>How can we help?</EmptyTitle>
                  <EmptyDescription>
                    A question, a bug, a little feedback. Tell us what's going
                    on and we'll get back to you here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <MessageScrollerProvider key={state.ticketId} autoScroll>
                <MessageScroller>
                  <MessageScrollerViewport>
                    <MessageScrollerContent className="gap-4 p-4">
                      {state.messages.map((message, index) => (
                        <MessageScrollerItem
                          key={message.id}
                          messageId={message.id}
                        >
                          {(index === 0 ||
                            dateLabel(state.messages[index - 1].created_at) !==
                              dateLabel(message.created_at)) && (
                            <Marker variant="separator" className="mb-4">
                              <MarkerContent>
                                {dateLabel(message.created_at)}
                              </MarkerContent>
                            </Marker>
                          )}
                          <SupportMessageRow
                            message={message}
                            showAuthor={
                              index === 0 ||
                              state.messages[index - 1].author_type !==
                                message.author_type ||
                              state.messages[index - 1].author_name !==
                                message.author_name
                            }
                          />
                        </MessageScrollerItem>
                      ))}
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </MessageScrollerProvider>
            )}
          </div>
          {state.ticketStatus === "resolved" ? (
            <div className="flex shrink-0 flex-col items-center gap-3 border-t p-4">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Check className="size-4" /> This conversation is resolved.
              </p>
              <Button variant="outline" onClick={() => chat.select(null)}>
                Start a new conversation
              </Button>
            </div>
          ) : (
            <form
              className="flex shrink-0 flex-col gap-3 border-t p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {!user && (
                <FieldGroup className="gap-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field>
                      <FieldLabel htmlFor="support-name">Name</FieldLabel>
                      <Input
                        id="support-name"
                        autoComplete="name"
                        maxLength={100}
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        disabled={locked}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="support-email">Email</FieldLabel>
                      <Input
                        id="support-email"
                        type="email"
                        autoComplete="email"
                        maxLength={254}
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={locked}
                      />
                    </Field>
                  </div>
                </FieldGroup>
              )}
              <Field>
                <FieldLabel className="sr-only" htmlFor="support-message">
                  Message to support
                </FieldLabel>
                <InputGroup className="has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30">
                  <InputGroupTextarea
                    id="support-message"
                    ref={composer}
                    placeholder="Write a message..."
                    className="min-h-20 max-h-36"
                    maxLength={5000}
                    value={state.draft}
                    disabled={locked || state.loading}
                    onChange={(e) => chat.setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        (e.metaKey || e.ctrlKey) &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <InputGroupAddon align="block-end">
                    <span className="flex-1 text-xs text-muted-foreground">
                      {state.sending ? "Sending..." : "We'll reply here."}
                    </span>
                    <InputGroupButton
                      type="submit"
                      variant="default"
                      size="icon-sm"
                      aria-label="Send message"
                      disabled={locked || state.loading || !state.draft.trim()}
                    >
                      {state.sending ? <Spinner /> : <ArrowUp />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
            </form>
          )}
        </>
      )}
    </div>
  );
}

function SupportMessageRow({
  message,
  showAuthor,
}: {
  message: SupportMessage;
  showAuthor: boolean;
}) {
  const own = message.author_type === "customer";
  return (
    <Message align={own ? "end" : "start"}>
      <MessageContent>
        {showAuthor && (
          <MessageHeader>
            {own ? "You" : message.author_name || "Pickle Balls"}
            {message.author_type === "AI" && " (AI)"}
          </MessageHeader>
        )}
        <Bubble
          variant={own ? "default" : "secondary"}
          align={own ? "end" : "start"}
        >
          <BubbleContent>
            <SupportMessageBody message={message} />
          </BubbleContent>
        </Bubble>
        <MessageFooter>
          <time dateTime={message.created_at}>
            {new Date(message.created_at).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}
