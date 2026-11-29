"use client";
import {
  ArrowUpRight,
  Camera,
  Check,
  Circle,
  Ellipsis,
  Pencil,
  Plus,
  Repeat,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DeleteAction } from "@/components/settings/delete-action";
import { useSocial } from "@/components/social/social-provider";
import { TaskDiscussion } from "@/components/social/task-discussion";
import {
  taskStatusLabel,
  taskStatusVariant,
} from "@/components/squad/proof-helpers";
import { useTimeZone } from "@/components/time-zone-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { appFetch } from "@/lib/app-refresh";
import { postHref } from "@/lib/navigation";
import { repeatLabel } from "@/lib/recurring-task-policy";
import type { SocialTask } from "@/lib/social-types";
import { canSubmitProof } from "@/lib/task-policy";
import { formatReplyTime } from "@/lib/time";

export function AddTaskButton() {
  const { openComposer } = useSocial();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => openComposer({ mode: "task" })}
    >
      <Plus data-icon="inline-start" /> Add task
    </Button>
  );
}

function MarkDoneButton({ task }: { task: SocialTask }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={async () => {
        if (pending) return;
        setPending(true);
        try {
          const response = await appFetch(
            `/api/commitments/${task.id}/complete`,
            { method: "POST" },
          );
          if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as {
              error?: string;
            };
            toast.add({
              title: body.error ?? "Could not mark the task done.",
              type: "error",
            });
          }
        } catch {
          toast.add({
            title: "Could not reach the server. Try again.",
            type: "error",
          });
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <Check data-icon="inline-start" />
      )}
      Mark done
    </Button>
  );
}

export function TaskProofButton({ task }: { task: SocialTask }) {
  const { openComposer, solo } = useSocial();
  if (
    !canSubmitProof({
      ...task,
      dueAt: new Date(task.dueAt),
      proofSubmittedAt: task.proofSubmittedAt
        ? new Date(task.proofSubmittedAt)
        : null,
    }) ||
    (task.proof && task.proof.reviewStatus !== "CHALLENGED")
  )
    return null;
  // Nobody can review a solo member's proof, so a photo is optional.
  const markDone = solo && !task.proof && !task.proofSubmittedAt;
  return (
    <>
      <Button
        size="sm"
        variant={markDone ? "outline" : "default"}
        onClick={() => openComposer({ mode: "proof", task })}
      >
        <Camera data-icon="inline-start" />
        {task.proof ? "Replace proof" : "Post proof"}
      </Button>
      {markDone && <MarkDoneButton task={task} />}
    </>
  );
}

function TaskMenu({ task, editable }: { task: SocialTask; editable: boolean }) {
  const { circleId, openComposer, recurringTasks } = useSocial();
  const [cancelOpen, setCancelOpen] = useState(false);
  const repeat = recurringTasks.find((item) => item.id === task.repeat?.id);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Options for ${task.title}`}
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuGroup>
            {editable && !task.proof && !task.proofSubmittedAt && (
              <DropdownMenuItem
                onClick={() => openComposer({ mode: "task", task })}
              >
                <Pencil /> Edit task
              </DropdownMenuItem>
            )}
            {repeat && (
              <DropdownMenuItem
                onClick={() => openComposer({ mode: "task", repeat })}
              >
                <Repeat /> Edit repeat
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setCancelOpen(true)}
            >
              <Trash2 /> Cancel task
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteAction
        label="Cancel task"
        title="Cancel this commitment?"
        description="The task stays in your history as Cancelled. Its proof, earlier proof versions, and proof discussions are permanently removed. Cancellation does not count as completing the task."
        endpoint={`/api/content/task/${task.id}`}
        body={{ circleId }}
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        hideTrigger
      />
    </>
  );
}

export function TaskList({
  tasks,
  mine,
  historical = false,
  focusId,
}: {
  tasks: SocialTask[];
  mine: boolean;
  historical?: boolean;
  focusId?: string;
}) {
  const timeZone = useTimeZone();
  const { circleId, openComposer } = useSocial();
  // Only name the circle's time zone when it differs from this device's.
  const [localZone, setLocalZone] = useState<string | null>(null);
  useEffect(() => {
    setLocalZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);
  useEffect(() => {
    if (focusId)
      document
        .getElementById(`task-${focusId}`)
        ?.scrollIntoView({ block: "start" });
  }, [focusId]);
  return (
    <div className="flex flex-col">
      {tasks.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {historical ? "No tasks for this day" : "No tasks yet"}
            </EmptyTitle>
            {historical && (
              <EmptyDescription>
                Choose another date or return to today.
              </EmptyDescription>
            )}
          </EmptyHeader>
          {mine && !historical && (
            <Button onClick={() => openComposer({ mode: "task" })}>
              <Plus data-icon="inline-start" /> Add a task
            </Button>
          )}
        </Empty>
      )}
      {tasks.map((task) => {
        const editable =
          mine &&
          task.status !== "CANCELLED" &&
          task.status !== "VERIFIED" &&
          new Date(task.dueAt).getTime() > Date.now();
        return (
          <article
            key={task.id}
            id={`task-${task.id}`}
            className="social-task"
            data-focused={focusId === task.id || undefined}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 text-muted-foreground">
                {task.status === "VERIFIED" ? (
                  <Check className="size-5 text-success" />
                ) : (
                  <Circle className="size-5" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h3 className="text-base font-medium leading-snug">
                  {task.proof ? (
                    <Link href={postHref(circleId, "proof", task.proof.id)}>
                      {task.title}
                    </Link>
                  ) : (
                    task.title
                  )}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-xs text-muted-foreground">
                    Proof due {formatReplyTime(task.dueAt, timeZone)}
                    {localZone && localZone !== timeZone
                      ? ` · ${timeZone.replaceAll("_", " ")}`
                      : null}
                  </p>
                  {task.status !== "OPEN" ||
                  task.proof?.reviewStatus === "CHALLENGED" ? (
                    <Badge
                      variant={
                        task.proof?.reviewStatus === "CHALLENGED"
                          ? "destructive"
                          : taskStatusVariant(task.status)
                      }
                    >
                      {task.proof?.reviewStatus === "CHALLENGED"
                        ? "Challenged"
                        : taskStatusLabel(task.status)}
                    </Badge>
                  ) : null}
                </div>
                {task.repeat && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Repeat className="size-3.5 shrink-0" />
                    {repeatLabel(task.repeat.weekdays)}
                  </p>
                )}
              </div>
              {mine &&
                !["VERIFIED", "MISSED", "CANCELLED"].includes(task.status) && (
                  <TaskMenu task={task} editable={editable} />
                )}
            </div>
            <TaskDiscussion
              taskId={task.id}
              title={task.title}
              focused={focusId === task.id}
              actions={
                <>
                  {task.proof && (
                    <Button
                      nativeButton={false}
                      variant="ghost"
                      size="sm"
                      render={
                        <Link
                          href={postHref(circleId, "proof", task.proof.id)}
                        />
                      }
                    >
                      <ArrowUpRight data-icon="inline-start" /> View proof
                    </Button>
                  )}
                  {mine && <TaskProofButton task={task} />}
                </>
              }
            />
          </article>
        );
      })}
    </div>
  );
}
