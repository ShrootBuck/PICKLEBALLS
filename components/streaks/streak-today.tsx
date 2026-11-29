"use client";

import { ArrowRight, Flame } from "lucide-react";
import Link from "next/link";
import { StreakLogButton } from "@/components/streaks/streak-log";
import { countLabel } from "@/components/streaks/streak-text";
import { StreakEmber } from "@/components/streaks/streak-visuals";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { StreakView } from "@/lib/streak-policy";

function hint(view: StreakView) {
  return `${view.summary.current} ${countLabel(view.kind, view.summary.current)}`;
}

export function StreakToday({ streaks }: { streaks: StreakView[] }) {
  if (!streaks.length) return null;
  return (
    <Card
      role="region"
      aria-labelledby="streak-today-title"
      className="today-panel"
    >
      <CardHeader>
        <CardTitle>
          <h2 id="streak-today-title" className="flex items-center gap-2">
            <Flame className="size-4 text-primary" />
            Keep your streaks going
          </h2>
        </CardTitle>
        <CardAction>
          <Link
            href="/streaks"
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            All streaks
            <ArrowRight className="size-3.5" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col">
          {streaks.map((view) => (
            <li key={view.id} className="streak-today-row">
              <StreakEmber
                count={view.summary.current}
                size={30}
                dim={view.summary.current === 0}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{view.title}</p>
                <p className="text-xs text-muted-foreground">{hint(view)}</p>
              </div>
              <div className="streak-today-action">
                <StreakLogButton streak={view} variant="outline" />
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
