"use client";

import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTitle } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { appFetch } from "@/lib/app-refresh";
import {
  editMentionText,
  insertMention,
  type MentionPerson,
  mentionDisplay,
  mentionQuery,
} from "@/lib/mentions";
import { cn } from "@/lib/utils";
import { zedUserId } from "@/lib/zed";

type Props = Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  conversationId?: string;
  circleId?: string;
  mentionsDisabled?: boolean;
};

export function MentionTextarea({
  value,
  onValueChange,
  conversationId,
  circleId,
  mentionsDisabled,
  ref,
  onKeyDown,
  onSelect,
  onFocus,
  onBlur,
  maxLength,
  ...props
}: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [people, setPeople] = useState<MentionPerson[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [selected, setSelected] = useState(0);
  const display = mentionDisplay(value);
  const query =
    !mentionsDisabled && focused && !dismissed
      ? mentionQuery(value, caret)
      : null;
  const active = Boolean(query) && !props.disabled;
  const matches = people
    .filter((person) =>
      person.name
        .toLocaleLowerCase()
        .includes(query?.query.toLocaleLowerCase() ?? ""),
    )
    .slice(0, 8);
  const index = Math.min(selected, Math.max(0, matches.length - 1));

  // Load only while a picker is needed. Scope changes and unmounts cancel stale results.
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (conversationId) params.set("conversationId", conversationId);
    else if (circleId) params.set("circleId", circleId);
    setStatus("loading");
    setPeople([]);
    void appFetch(`/api/mentions?${params}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load people.");
        const result = await response.json();
        if (!controller.signal.aborted) {
          setPeople(result.people);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [active, circleId, conversationId]);

  useEffect(() => {
    if (active)
      document
        .getElementById(`${listId}-${index}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, index, listId]);

  function choose(person: MentionPerson) {
    if (!query) return;
    const next = insertMention(value, query.start, query.end, person);
    if (maxLength && next.value.length > maxLength) return;
    onValueChange(next.value);
    setDismissed(true);
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(next.caret, next.caret);
      setCaret(next.caret);
    });
  }

  return (
    <Popover
      open={active}
      onOpenChange={(open) => {
        if (!open) setDismissed(true);
      }}
      modal={false}
    >
      <Textarea
        {...props}
        ref={(element) => {
          input.current = element;
          if (typeof ref === "function") ref(element);
          else if (ref) ref.current = element;
        }}
        value={display.text}
        maxLength={
          maxLength
            ? Math.max(
                display.text.length,
                maxLength - (value.length - display.text.length),
              )
            : undefined
        }
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={active ? listId : undefined}
        aria-activedescendant={
          active && matches.length && status === "ready"
            ? `${listId}-${index}`
            : undefined
        }
        onChange={(event) => {
          const next = editMentionText(value, event.target.value);
          if (!maxLength || next.length <= maxLength) onValueChange(next);
          setCaret(event.target.selectionStart);
          setDismissed(false);
          setSelected(0);
        }}
        onSelect={(event) => {
          setCaret(
            event.currentTarget.selectionStart ===
              event.currentTarget.selectionEnd
              ? event.currentTarget.selectionStart
              : -1,
          );
          onSelect?.(event);
        }}
        onFocus={(event) => {
          setFocused(true);
          setCaret(event.currentTarget.selectionStart);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (
            active &&
            !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229
          ) {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setDismissed(true);
              return;
            }
            if (matches.length && status === "ready") {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setSelected(
                  (index +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    matches.length) %
                    matches.length,
                );
                return;
              }
              if (
                (event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.metaKey &&
                  !event.ctrlKey) ||
                event.key === "Tab"
              ) {
                event.preventDefault();
                choose(matches[index]);
                return;
              }
            }
            // Enter must not accidentally send while suggestions are still loading.
            if (
              status === "loading" &&
              event.key === "Enter" &&
              !event.shiftKey
            ) {
              event.preventDefault();
              return;
            }
          }
          onKeyDown?.(event);
        }}
      />
      <PopoverContent
        anchor={input}
        side="top"
        align="start"
        initialFocus={false}
        finalFocus={false}
        className="w-72 gap-1 p-1.5"
        onPointerDown={(event) => event.preventDefault()}
      >
        <PopoverTitle className="px-2 py-1">Mention someone</PopoverTitle>
        <div
          id={listId}
          role="listbox"
          aria-label="People to mention"
          className="max-h-52 overflow-y-auto"
        >
          {status === "ready"
            ? matches.map((person, option) => {
                const fits =
                  !maxLength ||
                  !query ||
                  insertMention(value, query.start, query.end, person).value
                    .length <= maxLength;
                return (
                  <div
                    key={person.id}
                    id={`${listId}-${option}`}
                    role="option"
                    aria-label={person.name}
                    aria-selected={option === index}
                    aria-disabled={!fits}
                    tabIndex={-1}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm",
                      option === index && "bg-accent text-accent-foreground",
                      !fits && "opacity-50",
                    )}
                    onPointerMove={() => setSelected(option)}
                    onClick={() => choose(person)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") choose(person);
                    }}
                  >
                    <Avatar className="size-7">
                      <AvatarImage
                        userId={person.id}
                        src={person.image ?? undefined}
                        alt=""
                      />
                      <AvatarFallback>{person.initials}</AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 truncate font-medium">
                      {person.name}
                    </span>
                    {person.id === zedUserId && (
                      <Badge variant="secondary">AI</Badge>
                    )}
                  </div>
                );
              })
            : null}
        </div>
        <output className="px-2 py-1 text-xs text-muted-foreground">
          {status === "loading"
            ? "Loading people..."
            : status === "error"
              ? "Couldn't load people. Type @ again to retry."
              : !matches.length
                ? "No matching people."
                : maxLength &&
                    query &&
                    insertMention(value, query.start, query.end, matches[index])
                      .value.length > maxLength
                  ? "Shorten your text to add this mention."
                  : "Choose a name to mention them."}
        </output>
      </PopoverContent>
    </Popover>
  );
}
