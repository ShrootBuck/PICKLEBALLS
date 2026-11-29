import { useLocalSearchParams } from "expo-router";
import { MessageCircle, Settings2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import type { SocialTask } from "../../../../../../lib/social-types";
import { useResource } from "../../../../data/state";
import { Discussion } from "../../../../features/feed";
import { TaskDetail } from "../../../../features/tasks";
import { Card, c, go, Loading, layout, Row, T, Tick } from "../../../../ui/kit";
import { Screen } from "../../../../ui/shell";

const label: Record<SocialTask["status"], string> = {
  OPEN: "Open",
  AWAITING_REVIEW: "In review",
  VERIFIED: "Verified",
  MISSED: "Missed",
  RENEGOTIATED: "Revised",
  CANCELLED: "Cancelled",
};

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error } = useResource<{ task: SocialTask; mine: boolean }>(
    `/api/mobile/task?id=${encodeURIComponent(id)}`,
  );
  const [manage, setManage] = useState(false);
  const task = data?.task;
  return (
    <Screen title="Task">
      {task ? (
        <>
          <View style={[layout.row, { gap: 14, paddingHorizontal: 4 }]}>
            <Tick
              state={
                task.status === "VERIFIED"
                  ? "done"
                  : task.status === "AWAITING_REVIEW"
                    ? "review"
                    : task.status === "MISSED"
                      ? "missed"
                      : "open"
              }
            />
            <View style={[layout.flex, { gap: 2 }]}>
              <T size={22} weight="600">
                {task.title}
              </T>
              <T size={14} color={c.muted}>
                {label[task.status]} · Proof due{" "}
                {new Date(task.dueAt).toLocaleString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </T>
            </View>
          </View>
          {(data.mine || task.proof) && (
            <Card list>
              {task.proof && (
                <Row
                  icon={MessageCircle}
                  title="Proof and reviews"
                  onPress={() => go(`/posts/proof/${task.proof?.id}`)}
                />
              )}
              {data.mine && (
                <Row
                  icon={Settings2}
                  title="Manage task"
                  detail="Post proof, edit, or cancel."
                  onPress={() => setManage(true)}
                />
              )}
            </Card>
          )}
          <Discussion type="COMMITMENT" id={id} />
          {manage && (
            <TaskDetail
              task={task}
              close={() => setManage(false)}
              showDiscussionLink={false}
            />
          )}
        </>
      ) : (
        <Loading error={error} />
      )}
    </Screen>
  );
}
