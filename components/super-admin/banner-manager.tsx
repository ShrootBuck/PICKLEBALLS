"use client";

import { Check, Megaphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BannerStrip } from "@/components/layout/global-banners";
import { PageHeader } from "@/components/layout/page-header";
import { BannerDateTimePicker } from "@/components/super-admin/banner-date-time-picker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { fetchBanners, useBannerClock, useBanners } from "@/lib/banner-client";
import {
  type Banner,
  type BannerSnapshot,
  bannerChangedEvent,
  bannerColorSchema,
  bannerInputSchema,
  bannerMessageLimit,
  bannerStatus,
} from "@/lib/banner-types";
import { browserTimeZone, localDateTimeValue, timeZoneLabel } from "@/lib/time";

const bannerColors = [
  { label: "Amber", value: "#fbbf24" },
  { label: "Orange", value: "#fb923c" },
  { label: "Red", value: "#ef4444" },
  { label: "Pink", value: "#f472b6" },
  { label: "Purple", value: "#a78bfa" },
  { label: "Blue", value: "#60a5fa" },
  { label: "Cyan", value: "#22d3ee" },
  { label: "Teal", value: "#2dd4bf" },
  { label: "Green", value: "#4ade80" },
  { label: "Slate", value: "#64748b" },
];

function formatTime(value: string, timeZone: string) {
  const bannerTimeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h12",
  });
  // Safari and Node choose different date/time separators. Keep SSR and
  // hydration identical, rather than letting a mismatch reset the editor.
  const parts = bannerTimeFormatter.formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("year")} at ${part("hour")}:${part("minute")} ${part("dayPeriod")}`;
}

function emptyDraft(now: number, timeZone: string) {
  return {
    timeZone,
    message: "",
    color: "#fbbf24",
    dismissible: false,
    startsAt: localDateTimeValue(new Date(now), timeZone),
    endsAt: localDateTimeValue(new Date(now + 3_600_000), timeZone),
  };
}

export function BannerManager({ initial }: { initial: BannerSnapshot }) {
  const snapshot = useBanners(initial, "/api/superadmin/banners");
  const now = useBannerClock(snapshot);
  const [draft, setDraft] = useState(() =>
    emptyDraft(initial.serverTime, "UTC"),
  );
  useEffect(() => {
    setDraft(emptyDraft(Date.now(), browserTimeZone()));
  }, []);
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const previewColor = bannerColorSchema.safeParse(draft.color).success
    ? draft.color
    : "#fbbf24";

  function reset() {
    setEditing(null);
    setDraft(emptyDraft(now, draft.timeZone));
    setError("");
    setInvalid([]);
  }
  function edit(banner: Banner) {
    setEditing(banner.id);
    setDraft({
      ...banner,
      timeZone: draft.timeZone,
      startsAt: localDateTimeValue(new Date(banner.startsAt), draft.timeZone),
      endsAt: localDateTimeValue(new Date(banner.endsAt), draft.timeZone),
    });
    setError("");
    setInvalid([]);
    setNotice("");
    form.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    form.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }
  async function save() {
    setError("");
    setNotice("");
    const parsed = bannerInputSchema.safeParse(draft);
    if (!parsed.success) {
      setInvalid(parsed.error.issues.map((issue) => String(issue.path[0])));
      setError(parsed.error.issues[0].message);
      return;
    }
    setInvalid([]);
    setPending(true);
    try {
      await fetchBanners(
        editing
          ? `/api/superadmin/banners/${editing}`
          : "/api/superadmin/banners",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(draft),
        },
      );
      window.dispatchEvent(new Event(bannerChangedEvent));
      setNotice(editing ? "Banner updated." : "Banner created.");
      reset();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't save this banner.",
      );
    } finally {
      setPending(false);
    }
  }
  async function remove(id: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await fetchBanners(`/api/superadmin/banners/${id}`, { method: "DELETE" });
      window.dispatchEvent(new Event(bannerChangedEvent));
      if (editing === id) reset();
      setNotice("Banner deleted.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't delete this banner.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Banners"
        description={`Show a message to everyone during a window you choose. Times are in ${timeZoneLabel(draft.timeZone)}.`}
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{editing ? "Edit banner" : "Create banner"}</h2>
          </CardTitle>
          <CardDescription>
            Overlapping banners appear together. Each banner ends automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            ref={form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="flex min-w-0 flex-col gap-5"
          >
            <FieldGroup>
              <Field data-invalid={invalid.includes("message")}>
                <FieldLabel htmlFor="banner-message">Message</FieldLabel>
                <Textarea
                  id="banner-message"
                  required
                  maxLength={bannerMessageLimit}
                  rows={3}
                  value={draft.message}
                  aria-invalid={invalid.includes("message")}
                  disabled={pending}
                  onChange={(event) =>
                    setDraft({ ...draft, message: event.target.value })
                  }
                  placeholder="What would you like everyone to know?"
                />
                <FieldDescription>
                  {draft.message.length}/{bannerMessageLimit} characters
                </FieldDescription>
              </Field>
              <Field data-invalid={invalid.includes("color")}>
                <FieldLabel id="banner-color-label">Color</FieldLabel>
                <ToggleGroup
                  aria-labelledby="banner-color-label"
                  variant="outline"
                  size="lg"
                  className="flex-wrap"
                  value={[draft.color.toLowerCase()]}
                  onValueChange={(values) => {
                    if (values[0]) setDraft({ ...draft, color: values[0] });
                  }}
                >
                  {bannerColors.map((color) => (
                    <ToggleGroupItem
                      key={color.value}
                      value={color.value}
                      aria-label={color.label}
                      disabled={pending}
                    >
                      <span
                        aria-hidden="true"
                        className="size-4 shrink-0 rounded-full border border-current/40"
                        style={{ backgroundColor: color.value }}
                      />
                      {color.label}
                      {draft.color.toLowerCase() === color.value ? (
                        <Check data-icon="inline-end" />
                      ) : null}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <FieldDescription>
                  Text color adjusts automatically for readability.
                </FieldDescription>
              </Field>
              <Field data-invalid={invalid.includes("color")}>
                <FieldLabel htmlFor="banner-color">Custom hex code</FieldLabel>
                <Input
                  id="banner-color"
                  aria-label="Color hex code"
                  className="max-w-36"
                  value={draft.color}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="#fbbf24"
                  maxLength={7}
                  pattern="#[0-9a-fA-F]{6}"
                  aria-invalid={invalid.includes("color")}
                  required
                  disabled={pending}
                  onChange={(event) =>
                    setDraft({ ...draft, color: event.target.value })
                  }
                />
                <FieldDescription>
                  Override any preset with a six-digit hex code.
                </FieldDescription>
              </Field>
              <FieldGroup className="sm:flex-row">
                <Field
                  className="min-w-0"
                  data-invalid={invalid.includes("startsAt")}
                >
                  <FieldLabel htmlFor="banner-start">Start banner</FieldLabel>
                  <BannerDateTimePicker
                    timeZone={draft.timeZone}
                    id="banner-start"
                    label="Start banner"
                    value={draft.startsAt}
                    disabled={pending}
                    invalid={invalid.includes("startsAt")}
                    onChange={(value) =>
                      setDraft({ ...draft, startsAt: value })
                    }
                  />
                </Field>
                <Field
                  className="min-w-0"
                  data-invalid={invalid.includes("endsAt")}
                >
                  <FieldLabel htmlFor="banner-end">End banner</FieldLabel>
                  <BannerDateTimePicker
                    timeZone={draft.timeZone}
                    id="banner-end"
                    label="End banner"
                    value={draft.endsAt}
                    disabled={pending}
                    invalid={invalid.includes("endsAt")}
                    onChange={(value) => setDraft({ ...draft, endsAt: value })}
                  />
                </Field>
              </FieldGroup>
              <Field orientation="horizontal">
                <Checkbox
                  id="banner-dismissible"
                  checked={draft.dismissible}
                  disabled={pending}
                  onCheckedChange={(checked) =>
                    setDraft({ ...draft, dismissible: checked })
                  }
                />
                <FieldContent>
                  <FieldLabel htmlFor="banner-dismissible">
                    Dismissible
                  </FieldLabel>
                  <FieldDescription>
                    Let people close this banner. Edits make it visible again.
                  </FieldDescription>
                </FieldContent>
              </Field>
            </FieldGroup>
            <section
              className="flex min-w-0 flex-col gap-2"
              aria-label="Banner preview"
            >
              <p className="text-sm font-medium">Preview</p>
              <div className="overflow-hidden rounded-lg border">
                <BannerStrip
                  banner={{
                    ...draft,
                    color: previewColor,
                    message:
                      draft.message.trim() || "Your message will appear here.",
                  }}
                />
              </div>
            </section>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending}>
                {pending
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Create banner"}
              </Button>
              {editing ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={reset}
                >
                  Cancel edit
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <output className="text-sm text-muted-foreground">{notice}</output>
      ) : null}
      {!snapshot.banners.length ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Megaphone />
            </EmptyMedia>
            <EmptyTitle>No banners yet</EmptyTitle>
            <EmptyDescription>
              Create a banner above to schedule your first message.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        ["Active", "Scheduled", "Ended"].map((status) => {
          const banners = snapshot.banners.filter(
            (banner) => bannerStatus(banner, now) === status,
          );
          return banners.length ? (
            <section
              key={status}
              className="flex min-w-0 flex-col gap-3"
              aria-label={`${status} banners`}
            >
              <h2 className="text-base font-semibold">
                {status} ({banners.length})
              </h2>
              {banners.map((banner) => (
                <Card key={banner.id} data-admin-banner-id={banner.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        {banner.dismissible ? "Dismissible" : "Cannot dismiss"}
                      </Badge>
                      <CardDescription>
                        {formatTime(banner.startsAt, draft.timeZone)} to{" "}
                        {formatTime(banner.endsAt, draft.timeZone)}{" "}
                        {timeZoneLabel(draft.timeZone)}
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-hidden rounded-lg border">
                      <BannerStrip banner={banner} />
                    </div>
                  </CardContent>
                  <CardFooter className="gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => edit(banner)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={pending}
                      onClick={() => void remove(banner.id)}
                    >
                      Delete
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </section>
          ) : null;
        })
      )}
    </>
  );
}
