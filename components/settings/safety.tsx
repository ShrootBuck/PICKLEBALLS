"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useSocial } from "@/components/social/social-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { appFetch } from "@/lib/app-refresh";
import {
  type ModerationKind,
  reportReasons,
  type SafetyState,
} from "@/lib/moderation-types";

export function Safety({
  initial: state,
  kind,
  id,
}: {
  initial: SafetyState;
  kind?: ModerationKind;
  id?: string;
}) {
  const router = useRouter();
  const { feeds } = useSocial();
  // Use the latest server snapshot for reports and blocks. Form choices
  // and pending submissions survive refreshes from other devices.
  const [reason, setReason] = useState<string>(reportReasons[0]);
  const [refreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false),
    [message, setMessage] = useState(""),
    [done, setDone] = useState(false);
  const busy = submitting || refreshing;
  async function act(body: Record<string, string>, confirmation: string) {
    setSubmitting(true);
    setMessage("");
    try {
      const response = await appFetch("/api/moderation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok)
        throw new Error((await response.json()).error ?? "Could not save.");
      if (body.action === "report" || body.action === "block") setDone(true);
      feeds.clear();
      startTransition(() => router.refresh());
      setMessage(confirmation);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {kind && id && !done && (
        <Card>
          <CardHeader>
            <CardTitle>Report or block</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-3">
            <Field className="max-w-xs">
              <FieldLabel htmlFor="report-reason">
                Reason for reporting
              </FieldLabel>
              <Select
                items={reportReasons.map((r) => ({ value: r, label: r }))}
                value={reason}
                onValueChange={(value) => {
                  if (value !== null) setReason(value);
                }}
              >
                <SelectTrigger id="report-reason" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    {reportReasons.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Button
              disabled={busy}
              onClick={() =>
                void act(
                  { action: "report", kind, id, reason },
                  "Report sent. This content is hidden from your feed pending review.",
                )
              }
            >
              Send report
            </Button>
            <p className="text-sm text-muted-foreground">
              Blocking hides this member’s posts and comments from you and yours
              from them.
            </p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act({ action: "block", kind, id }, "Member blocked.")
              }
            >
              Block this member
            </Button>
          </CardContent>
        </Card>
      )}
      {message && <output>{message}</output>}
      {state.canModerate && (
        <Card>
          <CardHeader>
            <CardTitle>Reports to review</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {!state.queue.length && <p>No pending reports.</p>}
            {state.queue.map((r) => (
              <article key={r.id} className="space-y-2 border-b pb-4">
                <strong>{r.reason}</strong>
                <p className="text-sm text-muted-foreground">
                  {r.circle} · {r.author} · {r.kind}
                </p>
                <p className="whitespace-pre-wrap break-words">{r.text}</p>
                {r.mediaIds.map((m, i) => (
                  <a
                    className="block underline"
                    key={m}
                    href={`/api/moderation/media/${r.id}/${m}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View attachment {i + 1}
                  </a>
                ))}
                <div className="flex gap-2">
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void act(
                        { action: "resolve", id: r.id, decision: "HIDDEN" },
                        "Content hidden from the circle.",
                      )
                    }
                  >
                    Hide content
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        { action: "resolve", id: r.id, decision: "DISMISSED" },
                        "Report dismissed.",
                      )
                    }
                  >
                    Dismiss report
                  </Button>
                </div>
              </article>
            ))}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Blocked members</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!state.blocked.length && <p>You haven’t blocked anyone.</p>}
          {state.blocked.map((u) => (
            <div className="flex justify-between" key={u.id}>
              <span>{u.name}</span>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act({ action: "unblock", id: u.id }, "Member unblocked.")
                }
              >
                Unblock
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Harassment, threats, hate, sexual or violent material, spam, and sharing
        someone’s private information are prohibited. Circle owners and the
        Pickle Balls operator review reports. Contact{" "}
        <a className="underline" href="mailto:zayd@zaydkrunz.com">
          zayd@zaydkrunz.com
        </a>{" "}
        for help.
      </p>
    </div>
  );
}
