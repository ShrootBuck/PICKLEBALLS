import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { SocialTask } from "../../../../../../lib/social-types";
import { useResource } from "../../../../data/state";
import { Discussion } from "../../../../features/feed";
import { TaskDetail } from "../../../../features/tasks";
import { Button, Card, go, Loading, T } from "../../../../ui/kit";
import { Screen } from "../../../../ui/shell";

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error } = useResource<{ task: SocialTask; mine: boolean }>(
    `/api/mobile/task?id=${encodeURIComponent(id)}`,
  );
  const [manage, setManage] = useState(false);
  return (
    <Screen title="Task">
      {data ? (
        <>
          <Card>
            <T size={22}>{data.task.title}</T>
            <T>Proof due {new Date(data.task.dueAt).toLocaleString()}</T>
            {data.mine && (
              <Button label="Manage task" onPress={() => setManage(true)} />
            )}
            {data.task.proof && (
              <Button
                label="Open proof and reviews"
                onPress={() => go(`/posts/proof/${data.task.proof?.id}`)}
              />
            )}
          </Card>
          <Discussion type="COMMITMENT" id={id} />
          {manage && (
            <TaskDetail
              task={data.task}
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
