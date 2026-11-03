"use client";

import { MoreHorizontal, Plus, Reply, SmilePlus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { MentionText } from "@/components/mentions/mention-text";
import { MessageAttachments } from "@/components/messages/message-attachments";
import { MessagePoll } from "@/components/messages/message-poll";
import { MessageSenderAvatar } from "@/components/messages/message-sender-avatar";
import { DeleteAction } from "@/components/settings/delete-action";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { messageRequest, messagesChanged } from "@/lib/direct-message-client";
import {
  type DirectMessageItem,
  type DirectReplyPreview,
  directEmojis,
  isEmojiOnly,
  messagePreview,
  type ThreadPlacement,
} from "@/lib/direct-message-types";
import { formatMessageClock, formatMessageTimestamp } from "@/lib/message-time";
import { zedReplyStatus, zedUserId } from "@/lib/zed";

const nameList = new Intl.ListFormat("en", { type: "conjunction" });
const ReactionPicker = dynamic(() => import("./reaction-picker"), {
  ssr: false,
  loading: () => (
    <output className="dm-emoji-loading">Loading emojis...</output>
  ),
});

// Touch screens have no hover, so a press and hold opens the message menu.
function useLongPress(open: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const touch = useRef(false);
  const fired = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  return {
    onPointerDown(event: React.PointerEvent) {
      touch.current = event.pointerType !== "mouse";
      if (!touch.current) return;
      fired.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        fired.current = true;
        open();
      }, 450);
    },
    onPointerMove(event: React.PointerEvent) {
      if (
        start.current &&
        Math.hypot(
          event.clientX - start.current.x,
          event.clientY - start.current.y,
        ) > 10
      )
        cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu(event: React.MouseEvent) {
      // Keep the browser's own menu for mouse users (copy, save image).
      if (!touch.current) return;
      event.preventDefault();
      cancel();
      open();
    },
    onClickCapture(event: React.MouseEvent) {
      // The finger lifting after a hold must not also open a photo.
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

export function DirectMessage({
  message,
  conversationId,
  viewerId,
  peerName,
  group,
  placement,
  timeZone,
  onUpdate,
  refresh,
  receipt,
  replyTo,
  onReply,
  onJump,
}: {
  message: DirectMessageItem;
  conversationId: string;
  viewerId: string;
  peerName: string;
  group: boolean;
  placement: ThreadPlacement;
  timeZone: string;
  onUpdate: (message: DirectMessageItem) => void;
  refresh: () => void;
  receipt?: "Sent" | "Seen" | "Saved";
  /** The quoted message, preferring the thread's freshest copy. */
  replyTo: DirectReplyPreview | null;
  onReply: () => void;
  onJump: (messageId: string) => void;
}) {
  const mine = message.senderId === viewerId;
  const zedStatus = zedReplyStatus(message.zedReply);
  const align = mine ? "end" : "start";
  const deleted = Boolean(message.deletedAt);
  const bubble = useRef<HTMLDivElement>(null);
  const moreEmojisButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [allEmojis, setAllEmojis] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const press = useLongPress(() => setOpen(true));
  const myReaction = message.reactions.find(
    (reaction) => reaction.userId === viewerId,
  )?.emoji;
  const reactions = [
    ...new Set(message.reactions.map((reaction) => reaction.emoji)),
  ];
  const reactorName = (reaction: DirectMessageItem["reactions"][number]) =>
    reaction.userId === viewerId ? "You" : reaction.user.name;
  // The viewer first, then everyone else alphabetically.
  const reactors = message.reactions.toSorted(
    (a, b) =>
      Number(b.userId === viewerId) - Number(a.userId === viewerId) ||
      a.user.name.localeCompare(b.user.name),
  );
  const emoji =
    !deleted && !message.mediaIds.length && isEmojiOnly(message.body);
  const senderName = mine ? "You" : (message.sender?.name ?? "Deleted member");
  const showAvatar = group && !mine;
  const endpoint = `/api/messages/${conversationId}/${message.id}`;
  async function react(emoji: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await messageRequest<{ message: DirectMessageItem }>(
        endpoint,
        "PUT",
        { emoji: emoji === myReaction ? null : emoji },
      );
      onUpdate(result.message);
      setOpen(false);
      setAllEmojis(false);
    } catch (cause) {
      toast.add({
        title:
          cause instanceof Error ? cause.message : "Couldn't react. Try again.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }
  const replyName = replyTo
    ? replyTo.senderId === viewerId
      ? "You"
      : (replyTo.sender?.name ?? "Deleted member")
    : "";
  return (
    <Message
      align={align}
      className="dm-message"
      data-first={placement.first}
      data-last={placement.last}
      data-menu-open={open || optionsOpen || deleteOpen || undefined}
    >
      {showAvatar &&
        (placement.last ? (
          <MessageSenderAvatar sender={message.sender} />
        ) : (
          <span className="dm-avatar-space" aria-hidden="true" />
        ))}
      <MessageContent className="dm-message-content">
        <MessageHeader
          className={
            group && !mine && placement.first ? "dm-sender" : "sr-only"
          }
        >
          {senderName}
          {message.senderId === zedUserId && (
            <Badge variant="secondary" className="ml-1.5">
              AI
            </Badge>
          )}
        </MessageHeader>
        <div className="dm-bubble-row">
          <Bubble
            ref={bubble}
            variant={
              deleted || message.poll
                ? "outline"
                : mine
                  ? "default"
                  : "secondary"
            }
            align={align}
            className="dm-bubble"
            data-emoji={emoji || undefined}
            data-reply={Boolean(replyTo && !deleted) || undefined}
            data-deleted={deleted || undefined}
            data-poll={Boolean(message.poll) || undefined}
            {...(deleted || message.poll ? {} : press)}
          >
            {replyTo && !deleted && (
              <Button
                variant="plain"
                size={null}
                type="button"
                className="dm-reply-quote"
                aria-label={`Replying to ${replyName}: ${messagePreview(replyTo)}. Show original message`}
                onClick={() => onJump(replyTo.id)}
              >
                <span className="dm-reply-name truncate">{replyName}</span>
                <span className="dm-reply-text truncate">
                  {messagePreview(replyTo)}
                </span>
              </Button>
            )}
            {!deleted && message.poll && (
              <BubbleContent className="dm-part">
                <MessagePoll
                  poll={message.poll}
                  messageId={message.id}
                  conversationId={conversationId}
                  viewerId={viewerId}
                  mine={mine}
                  onUpdate={onUpdate}
                  refresh={refresh}
                />
              </BubbleContent>
            )}
            {!deleted && message.mediaIds.length > 0 && (
              <div className="dm-part dm-media">
                <MessageAttachments ids={message.mediaIds} />
              </div>
            )}
            {((message.body && !message.poll) || deleted) && (
              <BubbleContent className="dm-part">
                <p className="dm-text">
                  {deleted ? (
                    "Message deleted"
                  ) : (
                    <MentionText>{message.body}</MentionText>
                  )}
                </p>
              </BubbleContent>
            )}
          </Bubble>
          <div className="dm-actions">
            {!deleted && (
              <Popover
                open={open}
                onOpenChange={(nextOpen) => {
                  setOpen(nextOpen);
                  if (!nextOpen) setAllEmojis(false);
                }}
              >
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="dm-action"
                      aria-label="React to message"
                    />
                  }
                >
                  <SmilePlus />
                </PopoverTrigger>
                <PopoverContent
                  anchor={bubble}
                  side="top"
                  align={mine ? "end" : "start"}
                  sideOffset={6}
                  className="dm-menu"
                >
                  <PopoverTitle className="sr-only">
                    React to message
                  </PopoverTitle>
                  {open && allEmojis ? (
                    <ReactionPicker
                      onSelect={(emoji) => void react(emoji)}
                      onBack={() => {
                        setAllEmojis(false);
                        requestAnimationFrame(() =>
                          moreEmojisButton.current?.focus(),
                        );
                      }}
                      selected={myReaction}
                      disabled={busy}
                    />
                  ) : (
                    <div className="dm-menu-emoji">
                      {directEmojis.map((emoji) => (
                        <Button
                          key={emoji}
                          variant="ghost"
                          size="icon"
                          className="dm-menu-emoji-button"
                          aria-label={`React ${emoji}`}
                          aria-pressed={myReaction === emoji}
                          disabled={busy}
                          onClick={() => void react(emoji)}
                        >
                          {emoji}
                        </Button>
                      ))}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="dm-menu-emoji-button"
                        aria-label="More emojis"
                        ref={moreEmojisButton}
                        onClick={() => setAllEmojis(true)}
                      >
                        <Plus />
                      </Button>
                    </div>
                  )}
                  {!allEmojis && reactors.length > 0 && (
                    <ul className="dm-menu-reactors" aria-label="Reactions">
                      {reactors.map((reaction) => (
                        <li key={reaction.userId} className="dm-menu-reactor">
                          <Avatar size="sm" aria-hidden="true">
                            <AvatarImage
                              userId={reaction.user.id}
                              src={reaction.user.image ?? undefined}
                              alt=""
                            />
                            <AvatarFallback>
                              {reaction.user.initials}
                            </AvatarFallback>
                          </Avatar>
                          <span className="dm-menu-reactor-name">
                            {reactorName(reaction)}
                          </span>
                          <span className="dm-menu-reactor-emoji">
                            {reaction.emoji}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </PopoverContent>
              </Popover>
            )}
            {!deleted && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="dm-action"
                aria-label="Reply to message"
                title="Reply"
                onClick={onReply}
              >
                <Reply />
              </Button>
            )}
            {mine && !deleted && (
              <>
                <DropdownMenu open={optionsOpen} onOpenChange={setOptionsOpen}>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="dm-action dm-more"
                        aria-label="Message options"
                        title="Message options"
                      />
                    }
                  >
                    <MoreHorizontal />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="top" align="end" className="w-44">
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setDeleteOpen(true)}
                      >
                        <Trash2 />
                        Delete message
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DeleteAction
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  hideTrigger
                  label="Delete message"
                  title="Delete this message?"
                  description="This removes the message and its attachments for everyone in this conversation."
                  endpoint={endpoint}
                  onDeleted={() => {
                    refresh();
                    messagesChanged();
                  }}
                />
              </>
            )}
            <time
              className="dm-time"
              dateTime={message.createdAt}
              title={formatMessageTimestamp(message.createdAt, timeZone)}
            >
              {formatMessageClock(message.createdAt, timeZone)}
            </time>
          </div>
        </div>
        {!deleted && reactions.length > 0 && (
          <div className="dm-reactions">
            {reactions.map((emoji) => {
              const names = reactors
                .filter((reaction) => reaction.emoji === emoji)
                .map(reactorName);
              const count = names.length;
              const yours = myReaction === emoji;
              return (
                <Button
                  variant="plain"
                  size={null}
                  key={emoji}
                  type="button"
                  className="dm-reaction"
                  title={`${nameList.format(names)} reacted ${emoji}`}
                  aria-label={`${emoji} reaction${yours ? ", remove yours" : ", react"}`}
                  aria-description={`${nameList.format(names)} reacted`}
                  aria-pressed={yours}
                  disabled={busy}
                  onClick={() => void react(emoji)}
                >
                  <span>{emoji}</span>
                  {count > 1 && <span className="tabular-nums">{count}</span>}
                </Button>
              );
            })}
          </div>
        )}
        {zedStatus && !deleted && (
          <MessageFooter className="dm-receipt" role="status">
            {(message.zedReply?.status === "PENDING" ||
              message.zedReply?.status === "RUNNING") && (
              <Spinner className="size-3" />
            )}
            {zedStatus}
          </MessageFooter>
        )}
        {receipt && !deleted && (
          <MessageFooter
            className="dm-receipt"
            title={
              receipt === "Seen"
                ? `Seen by ${peerName}`
                : receipt === "Saved"
                  ? "Note saved"
                  : "Message sent"
            }
          >
            {receipt}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}
