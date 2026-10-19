"use client";
import { Bug, HelpCircle, Lightbulb, Send } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { SupportAttachments } from "@/components/support/support-attachments";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { supportMutation, useSupportDraft } from "@/lib/support-client";
import {
  type SupportAttachment,
  type SupportCategory,
  type SupportContext,
  supportPagePath,
} from "@/lib/support-types";

export function SupportNew({ viewerId }: { viewerId: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const id = useId();
  const [draft, setDraft, loaded] = useSupportDraft(
    `pb:support:${viewerId}:new`,
    {
      subject: "",
      body: "",
      category: (search.get("category") === "BUG"
        ? "BUG"
        : "FEEDBACK") as SupportCategory,
      files: [] as SupportAttachment[],
      clientId: "",
      attempt: "",
      share: true,
    },
  );
  const [context, setContext] = useState<SupportContext>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const source = search.get("from") || "/help";
  const errorId = search.get("errorId") || undefined;
  useEffect(() => {
    setContext({
      page: supportPagePath(source),
      browser: navigator.userAgent.slice(0, 500),
      viewport: `${innerWidth} x ${innerHeight}`,
      ...(errorId && /^[a-zA-Z0-9_-]{1,100}$/.test(errorId) ? { errorId } : {}),
    });
  }, [source, errorId]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || uploading) return;
    const attempt = JSON.stringify([
      draft.subject,
      draft.body,
      draft.category,
      draft.files,
      draft.share,
      context,
    ]);
    const clientId =
      draft.clientId && draft.attempt === attempt
        ? draft.clientId
        : crypto.randomUUID();
    setDraft((value) => ({ ...value, clientId, attempt }));
    setBusy(true);
    setError("");
    try {
      const result = await supportMutation<{ id: string }>("/api/support", {
        clientId,
        subject: draft.subject,
        body: draft.body,
        category: draft.category,
        attachmentIds: draft.files.map((file) => file.id),
        ...(draft.share ? { context } : {}),
      });
      setDraft({
        subject: "",
        body: "",
        category: "FEEDBACK",
        files: [],
        clientId: "",
        attempt: "",
        share: true,
      });
      router.push(`/help?thread=${encodeURIComponent(result.id)}`);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Couldn't send your message. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="support-new" aria-label="New conversation">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight">
          What's on your mind?
        </h2>
        <p className="text-sm text-muted-foreground">
          Something broken, an idea, or a question? Send it straight to the
          team. Only you and the team can see this conversation.
        </p>
      </div>
      <form onSubmit={submit} className="flex min-w-0 flex-col gap-5">
        <FieldGroup>
          <Field>
            <FieldLabel>How can we help?</FieldLabel>
            <ToggleGroup
              value={[draft.category]}
              onValueChange={(values) => {
                if (values[0])
                  setDraft((value) => ({
                    ...value,
                    category: values[0] as SupportCategory,
                  }));
              }}
              variant="outline"
              spacing={1}
              className="flex-wrap"
              disabled={busy || !loaded}
              aria-label="Message type"
            >
              <ToggleGroupItem value="BUG" aria-label="Report a problem">
                <Bug /> Problem
              </ToggleGroupItem>
              <ToggleGroupItem value="FEEDBACK" aria-label="Share feedback">
                <Lightbulb /> Feedback
              </ToggleGroupItem>
              <ToggleGroupItem value="QUESTION" aria-label="Ask for help">
                <HelpCircle /> Help
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-subject`}>Subject</FieldLabel>
            <Input
              id={`${id}-subject`}
              placeholder="A short summary"
              required
              maxLength={160}
              value={draft.subject}
              disabled={busy || !loaded}
              onChange={(event) =>
                setDraft((value) => ({ ...value, subject: event.target.value }))
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-message`}>
              {draft.category === "BUG"
                ? "What happened?"
                : draft.category === "QUESTION"
                  ? "What do you need help with?"
                  : "Tell us your idea"}
            </FieldLabel>
            <Textarea
              id={`${id}-message`}
              required
              rows={5}
              maxLength={8000}
              value={draft.body}
              disabled={busy || !loaded}
              placeholder={
                draft.category === "BUG"
                  ? "What were you trying to do, and what happened instead?"
                  : draft.category === "QUESTION"
                    ? "Tell us what you're trying to do and where you're stuck."
                    : "What would make Pickle Balls more useful for you?"
              }
              onChange={(event) =>
                setDraft((value) => ({ ...value, body: event.target.value }))
              }
            />
            {draft.category === "BUG" && (
              <FieldDescription>
                Steps to reproduce it and a screenshot are especially helpful.
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
        <SupportAttachments
          files={draft.files}
          onChange={(files) => setDraft((value) => ({ ...value, files }))}
          disabled={busy || !loaded}
          onUploading={setUploading}
        />
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-details`}
            checked={draft.share}
            onCheckedChange={(share) =>
              setDraft((value) => ({ ...value, share: Boolean(share) }))
            }
            disabled={busy}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <FieldLabel htmlFor={`${id}-details`}>
              Include page and device details
            </FieldLabel>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">See what's shared</summary>
              <dl className="mt-2 flex flex-col gap-1 break-all">
                <dt>Page</dt>
                <dd>{context.page}</dd>
                <dt>Browser</dt>
                <dd>{context.browser}</dd>
                <dt>Window size</dt>
                <dd>{context.viewport}</dd>
                {context.errorId && (
                  <>
                    <dt>Error reference</dt>
                    <dd>{context.errorId}</dd>
                  </>
                )}
              </dl>
              <p className="mt-2">
                Your messages, tasks, and browsing history are not included. The
                app version is saved with your report.
              </p>
            </details>
          </div>
        </Field>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button
          type="submit"
          disabled={busy || uploading || !loaded}
          className="self-start"
        >
          <Send data-icon="inline-start" />
          {busy ? "Sending…" : "Send message"}
        </Button>
      </form>
    </section>
  );
}
