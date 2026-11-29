"use client";

import { Check, ChevronDown, Copy, Link2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { appFetch } from "@/lib/app-refresh";

export type InviteLink = {
  id: string;
  url: string | null;
  expiresAt: string;
  expiresLabel: string;
  revokedAt: string | null;
  joinCount: number;
};

function ShareLink({
  link,
  pending,
  revoke,
}: {
  link: InviteLink;
  pending: boolean;
  revoke: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const remaining = new Date(link.expiresAt).getTime() - Date.now();
      if (remaining <= 0) setExpired(true);
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    check();
    return () => clearTimeout(timer);
  }, [link.expiresAt]);
  return (
    <li className="flex min-w-0 flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          {expired ? "Expired" : "Reusable link"}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {link.joinCount} joined
        </span>
      </div>
      {link.url && !expired ? (
        <Input
          ref={input}
          aria-label="Group invite link"
          readOnly
          value={link.url}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
      <p className="text-xs text-muted-foreground">
        {expired ? "Expired" : "Expires"} {link.expiresLabel}.
        {!link.url && !expired ? " Create a new link to share again." : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        {link.url && !expired ? (
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                if (!link.url) return;
                await navigator.clipboard.writeText(link.url);
                setCopied(true);
              } catch {
                input.current?.focus();
                input.current?.select();
                toast.add({
                  title: "Link selected. Copy it manually to share.",
                  type: "info",
                });
              }
            }}
          >
            {copied ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied ? "Copied" : "Copy group link"}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={revoke}
        >
          <X data-icon="inline-start" />
          Revoke link
        </Button>
      </div>
    </li>
  );
}

export function GroupInvitePanel({
  initial,
  circleId,
}: {
  initial: InviteLink[];
  circleId: string;
}) {
  const [links, setLinks] = useState(initial);
  const [days, setDays] = useState("7");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setLinks(initial);
  }, [initial]);
  async function mutate(id?: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await appFetch("/api/admin/invite-links", {
        method: id ? "DELETE" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          id ? { id, circleId } : { days: Number(days), circleId },
        ),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error ?? "Could not update invite links.");
      setLinks((current) =>
        id
          ? current.filter((link) => link.id !== id)
          : [body, ...current.filter((link) => link.id !== body.id)],
      );
      if (id)
        toast.add({
          title: "Link revoked. Existing members stay in the circle.",
          type: "success",
        });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not connect. Try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const createForm = (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void mutate();
      }}
      className="flex flex-col gap-4"
    >
      <FieldGroup>
        <Field>
          <FieldLabel id="group-link-expiration">Link expires after</FieldLabel>
          <ToggleGroup
            aria-labelledby="group-link-expiration"
            value={[days]}
            onValueChange={(values) => {
              if (values[0]) setDays(values[0]);
            }}
            disabled={pending}
            variant="outline"
          >
            <ToggleGroupItem value="1">1 day</ToggleGroupItem>
            <ToggleGroupItem value="7">7 days</ToggleGroupItem>
            <ToggleGroupItem value="30">30 days</ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </FieldGroup>
      <Button type="submit" disabled={pending} className="w-full sm:w-fit">
        {pending ? (
          <Spinner data-icon="inline-start" />
        ) : links.length ? (
          <Plus data-icon="inline-start" />
        ) : (
          <Link2 data-icon="inline-start" />
        )}
        {links.length ? "Create another group link" : "Create group link"}
      </Button>
    </form>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Invite your group</CardTitle>
        <CardDescription>
          One link for your whole group chat. Friends sign in and join, even at
          the same time.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-5">
        <p className="text-sm text-muted-foreground">
          Anyone with the link can join as a member until it expires or you
          revoke it. You can copy it again here anytime.
        </p>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Could not update links</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {links.length ? (
          <ul
            aria-label="Group invite links"
            className="min-w-0 divide-y divide-border"
          >
            {links.map((link) => (
              <ShareLink
                key={link.id}
                link={link}
                pending={pending}
                revoke={() => {
                  void mutate(link.id);
                }}
              />
            ))}
          </ul>
        ) : null}
        {links.length ? (
          <Collapsible className="flex flex-col items-start gap-2">
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" className="-ml-2" />}
            >
              Create another link
              <ChevronDown
                data-icon="inline-end"
                className="transition-transform in-data-[panel-open]:rotate-180"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="w-full">
              {createForm}
            </CollapsibleContent>
          </Collapsible>
        ) : (
          createForm
        )}
      </CardContent>
    </Card>
  );
}
