"use client";

import { useSocial } from "@/components/social/social-provider";
import { Progress } from "@/components/ui/progress";
import { celebrating } from "@/lib/new-year";
import { isCurrentDayTask } from "@/lib/task-policy";
import { NewYear } from "./new-year";

export function TodaySummary({ date }: { date: string }) {
  const { day, tasks: allTasks } = useSocial();
  const tasks = allTasks.filter((task) => isCurrentDayTask(task, day));
  const verified = tasks.filter((task) => task.status === "VERIFIED").length;
  const reviewing = tasks.filter(
    (task) => task.status === "AWAITING_REVIEW",
  ).length;
  const open = tasks.filter(
    (task) => task.status === "OPEN" || task.status === "RENEGOTIATED",
  ).length;
  return (
    <header className="today-overview">
      {celebrating(day) && <NewYear day={day} />}
      <div className="today-heading">
        <h1 className="page-title">{date}</h1>
      </div>
      <section aria-label="Today at a glance" className="today-stats">
        <div>
          <p className="today-stat-value">
            {verified}
            <span>/{tasks.length}</span>
          </p>
          <p className="today-stat-label">Verified</p>
          <Progress
            value={tasks.length ? (verified / tasks.length) * 100 : 0}
            aria-label={`${verified} of ${tasks.length} tasks verified`}
            className="mt-2"
          />
        </div>
        <div>
          <p className="today-stat-value">{open}</p>
          <p className="today-stat-label">Need proof</p>
        </div>
        <div>
          <p className="today-stat-value">{reviewing}</p>
          <p className="today-stat-label">In review</p>
        </div>
      </section>
    </header>
  );
}
