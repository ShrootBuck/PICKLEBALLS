import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { DeviceEventEmitter, View } from "react-native";
import {
  moderationKinds,
  reportReasons,
  type SafetyState,
} from "../../../lib/moderation-types";
import { useAction, useResource } from "../data/state";
import { Button, Card, c, Loading, Notice, Section, T } from "../ui/kit";
import { Attachments } from "./feed";

export function Safety() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  const { data, error } = useResource<SafetyState>("/api/moderation");
  const a = useAction();
  const [reason, setReason] = useState<string>(reportReasons[0]),
    [completed, setCompleted] = useState(""),
    [message, setMessage] = useState("");
  const validKind = moderationKinds.find((k) => k === kind);
  const target = `${kind}/${id}`;
  function act(body: Record<string, string>, confirmation: string) {
    void a.run(async () => {
      await a.mutate("/api/moderation", "POST", body);
      if (body.action === "report" || body.action === "block")
        setCompleted(target);
      DeviceEventEmitter.emit("moderation-changed");
      setMessage(confirmation);
    });
  }
  if (!data) return <Loading error={error} />;
  return (
    <>
      {id && validKind && completed !== target && (
        <Section title="Report or block">
          <Card title="Reason for reporting">
            {reportReasons.map((r) => (
              <Button
                key={r}
                kind="outline"
                label={r}
                selected={reason === r}
                onPress={() => setReason(r)}
              />
            ))}
            <Button
              kind="primary"
              disabled={a.busy}
              label="Send report"
              onPress={() =>
                act(
                  { action: "report", kind: validKind, id, reason },
                  "Report sent. This content is hidden from your feed pending review.",
                )
              }
            />
            <T color={c.muted}>
              Blocking hides this member’s posts and comments from you and yours
              from them.
            </T>
            <Button
              kind="outline"
              disabled={a.busy}
              label="Block this member"
              onPress={() =>
                act({ action: "block", kind: validKind, id }, "Member blocked.")
              }
            />
          </Card>
        </Section>
      )}
      {Boolean(message) && <T>{message}</T>}
      <Notice message={a.error || error} />
      {data.canModerate && (
        <Section title="Reports to review">
          {!data.queue.length && <T color={c.muted}>No pending reports.</T>}
          {data.queue.map((r) => (
            <Card key={r.id} title={r.reason}>
              <T color={c.muted}>
                {r.circle} · {r.author} · {r.kind}
              </T>
              <T>{r.text}</T>
              <Attachments ids={r.mediaIds} reportId={r.id} />
              <Button
                label="Hide content"
                kind="primary"
                disabled={a.busy}
                onPress={() =>
                  act(
                    { action: "resolve", id: r.id, decision: "HIDDEN" },
                    "Content hidden from the circle.",
                  )
                }
              />
              <Button
                label="Dismiss report"
                kind="outline"
                disabled={a.busy}
                onPress={() =>
                  act(
                    { action: "resolve", id: r.id, decision: "DISMISSED" },
                    "Report dismissed.",
                  )
                }
              />
            </Card>
          ))}
        </Section>
      )}
      <Section title="Blocked members">
        <Card>
          {!data.blocked.length && (
            <T color={c.muted}>You haven’t blocked anyone.</T>
          )}
          {data.blocked.map((u) => (
            <View key={u.id}>
              <T>{u.name}</T>
              <Button
                label="Unblock"
                disabled={a.busy}
                onPress={() =>
                  act({ action: "unblock", id: u.id }, "Member unblocked.")
                }
              />
            </View>
          ))}
        </Card>
      </Section>
      <T color={c.muted}>
        Harassment, threats, hate, sexual or violent material, spam, and sharing
        someone’s private information are prohibited. Circle owners and the
        Pickle Balls operator review reports.
      </T>
      <Button
        label="Email zayd@zaydkrunz.com"
        kind="plain"
        onPress={() => void Linking.openURL("mailto:zayd@zaydkrunz.com")}
      />
    </>
  );
}
