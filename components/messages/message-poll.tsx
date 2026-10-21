"use client";

import { ChartNoAxesColumnIncreasing } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { messageRequest, messagesChanged } from "@/lib/direct-message-client";
import type { DirectMessageItem } from "@/lib/direct-message-types";
import type { MessagePoll as Poll } from "@/lib/message-poll-types";

export function MessagePoll({
  poll,
  messageId,
  conversationId,
  viewerId,
  mine,
  onUpdate,
  refresh,
}: {
  poll: Poll;
  messageId: string;
  conversationId: string;
  viewerId: string;
  mine: boolean;
  onUpdate: (message: DirectMessageItem) => void;
  refresh: () => void;
}) {
  const id = useId();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const selected = poll.options
    .filter((option) => option.voters.some((voter) => voter.id === viewerId))
    .map((option) => option.id);
  const total = new Set(
    poll.options.flatMap((option) => option.voters.map((voter) => voter.id)),
  ).size;
  const closed = Boolean(poll.closedAt);
  async function update(optionIds: string[] | null) {
    if (lock.current || closed) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await messageRequest<{ message: DirectMessageItem }>(
        `/api/messages/${conversationId}/${messageId}/poll`,
        optionIds === null ? "PATCH" : "PUT",
        optionIds === null ? undefined : { optionIds },
      );
      onUpdate(result.message);
      messagesChanged();
    } catch (cause) {
      toast.add({
        title:
          cause instanceof Error
            ? cause.message
            : "Couldn't update the poll. Try again.",
        type: "error",
      });
      refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="dm-poll"
      aria-label={`Poll: ${poll.question}`}
      aria-busy={busy}
    >
      <div className="dm-poll-caption">
        <ChartNoAxesColumnIncreasing aria-hidden="true" />
        {closed ? "Poll closed" : "Poll"}
      </div>
      <h3 className="dm-poll-question">{poll.question}</h3>
      <p className="dm-poll-hint">
        {closed
          ? "Final results"
          : poll.multiple
            ? "Choose one or more answers"
            : "Choose one answer"}
      </p>
      <div className="flex flex-col gap-4">
        {poll.options.map((option) => {
          const count = option.voters.length;
          const percent = total ? Math.round((count / total) * 100) : 0;
          return (
            <div key={option.id} className="flex flex-col gap-2">
              <Field orientation="horizontal">
                <Checkbox
                  id={`${id}-${option.id}`}
                  checked={selected.includes(option.id)}
                  disabled={busy || closed}
                  onCheckedChange={(checked) =>
                    void update(
                      checked
                        ? poll.multiple
                          ? [...selected, option.id]
                          : [option.id]
                        : selected.filter((value) => value !== option.id),
                    )
                  }
                />
                <FieldLabel
                  htmlFor={`${id}-${option.id}`}
                  className="min-w-0 flex-1"
                >
                  <span className="wrap-anywhere">{option.label}</span>
                </FieldLabel>
                <span
                  className="dm-poll-count"
                  title={`${count} ${count === 1 ? "vote" : "votes"}, ${percent}%`}
                >
                  {count} · {percent}%
                </span>
              </Field>
              <Progress
                value={percent}
                aria-label={`${option.label}: share of voters`}
              />
            </div>
          );
        })}
      </div>
      <div className="dm-poll-footer">
        <span aria-live="polite">
          {total} {total === 1 ? "voter" : "voters"}
        </span>
        <Dialog>
          <DialogTrigger
            render={<Button type="button" variant="ghost" size="xs" />}
          >
            View votes
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Votes</DialogTitle>
              <DialogDescription>{poll.question}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-5">
              {poll.options.map((option) => (
                <div key={option.id} className="flex flex-col gap-1">
                  <h4 className="font-medium wrap-anywhere">
                    {option.label} ({option.voters.length})
                  </h4>
                  <p className="text-muted-foreground wrap-anywhere">
                    {option.voters.length
                      ? option.voters
                          .map((voter) =>
                            voter.id === viewerId ? "You" : voter.name,
                          )
                          .join(", ")
                      : "No votes yet"}
                  </p>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </div>
      {!closed && (selected.length > 0 || mine) && (
        <div className="flex flex-wrap gap-2">
          {selected.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => void update([])}
            >
              Remove vote
            </Button>
          )}
          {mine && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => void update(null)}
            >
              Close poll
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
