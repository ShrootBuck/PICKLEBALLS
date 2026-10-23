"use client";

import { useRouter } from "next/navigation";
import {
  CircleNameDialog,
  type SavedCircle,
} from "@/components/circles/circle-name-dialog";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { timeZoneLabel } from "@/lib/time";

export function CircleSettings({
  circle,
  owner,
}: {
  circle: SavedCircle;
  owner: boolean;
}) {
  const router = useRouter();
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Circle settings</h2>
        </CardTitle>
        <CardDescription>{circle.name}</CardDescription>
        {owner && (
          <CardAction>
            <CircleNameDialog
              circle={circle}
              onSaved={() => router.refresh()}
            />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="font-medium">{timeZoneLabel(circle.timeZone)}</p>
        <p className="text-sm text-muted-foreground">
          Everyone in this circle shares the same calendar days and reminder
          times.{!owner && " The owner can change this time zone."}
        </p>
      </CardContent>
    </Card>
  );
}
