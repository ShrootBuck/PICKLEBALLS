"use client";

import { CurrentTaskList } from "@/components/social/current-task-list";
import { RecurringTaskList } from "@/components/social/recurring-task-list";
import { useSocial } from "@/components/social/social-provider";
import { AddTaskButton } from "@/components/social/task-list";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function TodayTasks({ focusId }: { focusId?: string }) {
  const { tasks, day, solo } = useSocial();
  return (
    <Card
      role="region"
      aria-labelledby="today-tasks"
      className="today-panel today-work"
    >
      <CardHeader className="border-b">
        <CardTitle className="text-base font-semibold">
          <h2 id="today-tasks">Your tasks</h2>
        </CardTitle>
        <CardDescription className="text-xs">
          {solo
            ? "Mark each task done or post proof by its deadline"
            : "Post proof by each task’s deadline"}
        </CardDescription>
        {tasks.length > 0 && (
          <CardAction>
            <AddTaskButton />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="today-task-list">
        <CurrentTaskList tasks={tasks} day={day} mine focusId={focusId} />
        <RecurringTaskList />
      </CardContent>
    </Card>
  );
}
