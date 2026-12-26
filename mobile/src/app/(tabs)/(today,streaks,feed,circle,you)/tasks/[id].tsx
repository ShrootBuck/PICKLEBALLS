import { useLocalSearchParams } from "expo-router";
import { MessageCircle, Settings2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import type { SocialTask } from "../../../../../../lib/social-types";
import { useApp, useResource } from "../../../../data/state";
import { taskDue, taskState } from "../../../../data/today";
import { Discussion } from "../../../../features/feed";
import { TaskDetail } from "../../../../features/tasks";
import { Card, c, go, Loading, layout, Row, T, Tick } from "../../../../ui/kit";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { circle } = useApp();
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
            <Tick state={taskState(task).tick} />
            <View style={[layout.flex, { gap: 2 }]}>
              <T size={22} weight="600">
                {task.title}
              </T>
              <T size={14} color={c.muted}>
                {taskState(task).label} · Proof due{" "}
                {taskDue(task, circle?.timeZone)}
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
