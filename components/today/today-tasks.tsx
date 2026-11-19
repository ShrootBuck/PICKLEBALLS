"use client";

import { CurrentTaskList } from "@/components/social/current-task-list";
import { RecurringTaskList } from "@/components/social/recurring-task-list";
import { useSocial } from "@/components/social/social-provider";
import { AddTaskButton } from "@/components/social/task-list";

export function TodayTasks({ focusId }: { focusId?: string }) {
  const { tasks, day, solo } = useSocial();
  return (
    <section aria-labelledby="today-tasks" className="today-card today-work">
      <div className="today-card-header">
        <div className="min-w-0">
          <h2 id="today-tasks" className="today-card-title">
            Your tasks
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {solo
              ? "Mark each task done or post proof by its deadline."
              : "Post proof by each task’s deadline."}
          </p>
        </div>
        {tasks.length > 0 && <AddTaskButton />}
      </div>
      <div className="today-task-list">
        <CurrentTaskList tasks={tasks} day={day} mine focusId={focusId} />
        <RecurringTaskList />
      </div>
    </section>
  );
}
