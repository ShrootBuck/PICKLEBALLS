import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { DeviceEventEmitter } from "react-native";
import {
  moderationKinds,
  reportReasons,
  type SafetyState,
} from "../../../lib/moderation-types";
import { useAction, useResource } from "../data/state";
import {
  Button,
  Card,
  c,
  Loading,
  Notice,
  Row,
  Section,
  T,
  useAccent,
} from "../ui/kit";
import { Attachments } from "./feed";

export function Safety() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  const { data, error } = useResource<SafetyState>("/api/moderation");
  const a = useAction();
  const accent = useAccent();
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
          <Card list title="Reason for reporting">
            {reportReasons.map((r) => (
              <Row
                key={r}
                title={r}
                chevron={false}
                onPress={() => setReason(r)}
                right={
                  reason === r ? <Check size={18} color={accent} /> : undefined
                }
              />
            ))}
          </Card>
          <Card>
            <Button
              full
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
              full
              kind="danger"
              disabled={a.busy}
              label="Block this member"
              onPress={() =>
                act({ action: "block", kind: validKind, id }, "Member blocked.")
              }
            />
          </Card>
        </Section>
      )}
      {Boolean(message) && (
        <Card>
          <T>{message}</T>
        </Card>
      )}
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
                full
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
                full
                label="Dismiss report"
                kind="secondary"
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
        {data.blocked.length ? (
          <Card list>
            {data.blocked.map((u) => (
              <Row
                key={u.id}
                title={u.name}
                right={
                  <Button
                    compact
                    label="Unblock"
                    disabled={a.busy}
                    onPress={() =>
                      act({ action: "unblock", id: u.id }, "Member unblocked.")
                    }
                  />
                }
              />
            ))}
          </Card>
        ) : (
          <T color={c.muted} style={{ paddingHorizontal: 4 }}>
            You haven’t blocked anyone.
          </T>
        )}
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
