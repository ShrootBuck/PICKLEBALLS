"use client";

import {
  ChevronDown,
  Ellipsis,
  Pause,
  Pencil,
  Play,
  Repeat,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { DeleteAction } from "@/components/settings/delete-action";
import { useSocial } from "@/components/social/social-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import { appFetch } from "@/lib/app-refresh";
import {
  isScheduledDay,
  nextScheduledDay,
  repeatLabel,
} from "@/lib/recurring-task-policy";
import type { SocialRecurringTask } from "@/lib/social-types";
import { formatDayShort } from "@/lib/time";

function nextLabel(
  repeat: SocialRecurringTask,
  day: string,
  hasToday: boolean,
) {
  if (repeat.paused) return "Paused";
  if (hasToday) return "On today’s list";
  const next = nextScheduledDay(repeat.weekdays, day);
  return next ? `Next ${formatDayShort(next)}` : "";
}

function RecurringTaskRow({ repeat }: { repeat: SocialRecurringTask }) {
  const { circleId, day, tasks, openComposer } = useSocial();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const hasToday = tasks.some(
    (task) => task.repeat?.id === repeat.id && task.day === day,
  );
  async function setPaused(paused: boolean) {
    if (pending) return;
    setPending(true);
    try {
      const response = await appFetch(
        `/api/commitments/recurring/${repeat.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ paused, circleId }),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(data.error ?? "Could not save. Try again.");
      toast.add({
        title: paused ? "Repeating task paused." : "Repeating task resumed.",
        description: paused
          ? "No new tasks until you resume it."
          : isScheduledDay(repeat.weekdays, day) && !hasToday
            ? "Today’s task is on your list."
            : undefined,
        type: "success",
      });
    } catch (cause) {
      toast.add({
        title:
          cause instanceof Error
            ? cause.message
            : "Could not reach the server. Try again.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <li className="flex items-center gap-3 py-3">
      <Repeat className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{repeat.title}</span>
        <span className="text-xs text-muted-foreground">
          {repeatLabel(repeat.weekdays).replace(/^Repeats /, "")}
          {" · "}
          {nextLabel(repeat, day, hasToday)}
        </span>
      </div>
      {repeat.paused && <Badge variant="secondary">Paused</Badge>}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              aria-label={`Options for repeating task ${repeat.title}`}
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuGroup>
            <DropdownMenuItem
              onClick={() => openComposer({ mode: "task", repeat })}
            >
              <Pencil /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void setPaused(!repeat.paused)}>
              {repeat.paused ? <Play /> : <Pause />}
              {repeat.paused ? "Resume" : "Pause"}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 /> Stop repeating
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteAction
        label="Stop repeating"
        title="Stop repeating this task?"
        description="No new tasks will be added. Tasks it already created, including today’s, stay on your list and in your history."
        endpoint={`/api/commitments/recurring/${repeat.id}`}
        body={{ circleId }}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        hideTrigger
      />
    </li>
  );
}

export function RecurringTaskList() {
  const { recurringTasks } = useSocial();
  if (!recurringTasks.length) return null;
  return (
    <Collapsible className="today-repeating">
      <CollapsibleTrigger
        render={
          <Button variant="ghost" className="group w-full justify-between" />
        }
      >
        <span className="flex items-center gap-2">
          <Repeat data-icon="inline-start" />
          Repeating · {recurringTasks.length}
        </span>
        <ChevronDown
          data-icon="inline-end"
          className="transition-transform group-aria-expanded:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col divide-y px-3">
          {recurringTasks.map((repeat) => (
            <RecurringTaskRow key={repeat.id} repeat={repeat} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
