import { Smartphone, Trophy } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Linking, Share, View } from "react-native";
import type { Banner, BannerSnapshot } from "../../../lib/banner-types";
import {
  deliveryPrivacy,
  moderationPrivacy,
  observePrivacy,
  screenTimeSharing,
  sleepSharing,
} from "../../../lib/privacy-disclosures";
import type { SocialMember } from "../../../lib/social-types";
import { browserTimeZone, dateKey } from "../../../lib/time";
import {
  invalidate,
  invalidatePath,
  useAction,
  useApp,
  useResource,
} from "../data/state";
import {
  Avatar,
  Badge,
  Button,
  Card,
  c,
  DateStepper,
  Empty,
  Field,
  go,
  Heading,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Sheet,
  T,
  Toggle,
} from "../ui/kit";
import { Attachments, relative } from "./feed";
import { MediaPicker, TaskRow } from "./tasks";

type Invite = {
  id: string;
  url: string | null;
  expiresLabel: string;
  joinCount: number;
};
export function Admin() {
  const { circle, reload } = useApp();
  const members = useResource<SocialMember[]>("/api/mobile/members");
  const invites = useResource<Invite[]>(
    circle?.role === "OWNER" ? "/api/admin/invite-links" : null,
  );
  const action = useAction();
  const [name, setName] = useState(circle?.name ?? "");
  const [zone, setZone] = useState(circle?.timeZone ?? "America/Phoenix");
  const [personalName, setPersonalName] = useState("");
  const [personal, setPersonal] = useState<{ id: string; url: string }>();
  const [member, setMember] = useState<SocialMember>();
  const [memberName, setMemberName] = useState("");
  const [removing, setRemoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  if (circle?.role !== "OWNER")
    return <Notice message="Only the circle owner can open these tools." />;
  return (
    <>
      <Heading title="Owner tools" detail={circle.name} />
      <Card title="Circle settings">
        <Field label="Circle name" value={name} onChangeText={setName} />
        <Field
          label="Time zone"
          value={zone}
          onChangeText={setZone}
          autoCapitalize="none"
        />
        <Button
          label="Save circle settings"
          kind="primary"
          disabled={action.busy}
          onPress={() =>
            action.run(async () => {
              await action.mutate(`/api/circles/${circle.id}`, "PATCH", {
                action: "settings",
                name,
                timeZone: zone,
              });
              await reload();
            })
          }
        />
      </Card>
      <Section title="Invite your people">
        <Card>
          <T color={c.muted}>
            Create a reusable link. Anyone with it can join before it expires.
          </T>
          <View style={layout.wrap}>
            {[1, 7, 30].map((days) => (
              <Button
                key={days}
                compact
                label={`${days} day${days === 1 ? "" : "s"}`}
                disabled={action.busy}
                onPress={() =>
                  action.run(async () => {
                    await action.mutate("/api/admin/invite-links", "POST", {
                      days,
                      circleId: circle.id,
                    });
                  })
                }
              />
            ))}
          </View>
        </Card>
        {invites.data?.map((link) => (
          <Card key={link.id}>
            <T size={13} color={c.muted}>
              Expires {link.expiresLabel} · {link.joinCount} joined
            </T>
            <T size={13}>{link.url ?? "This link is unavailable."}</T>
            <View style={layout.wrap}>
              {link.url && (
                <Button
                  kind="outline"
                  label="Share invite"
                  onPress={() => {
                    void Share.share({ message: link.url ?? "" });
                  }}
                />
              )}
              <Button
                label="Revoke"
                kind="danger"
                disabled={action.busy}
                onPress={() =>
                  action.run(async () => {
                    await action.mutate("/api/admin/invite-links", "DELETE", {
                      id: link.id,
                      circleId: circle.id,
                    });
                  })
                }
              />
            </View>
          </Card>
        ))}
        <Card>
          <Field
            label="Invite one person by name"
            value={personalName}
            onChangeText={setPersonalName}
            maxLength={80}
          />
          <Button
            kind="outline"
            label="Create personal invite"
            disabled={action.busy || !personalName.trim()}
            onPress={() =>
              action.run(async () => {
                setPersonal(
                  await action.mutate<{ id: string; url: string }>(
                    "/api/admin/invites",
                    "POST",
                    { label: personalName },
                  ),
                );
              })
            }
          />
          {personal && (
            <>
              <T>{personal.url}</T>
              <View style={layout.wrap}>
                <Button
                  kind="outline"
                  label="Share personal invite"
                  onPress={() => {
                    void Share.share({ message: personal.url });
                  }}
                />
                <Button
                  kind="danger"
                  label="Revoke personal invite"
                  onPress={() =>
                    action.run(async () => {
                      await action.mutate(
                        `/api/admin/invites/${personal.id}`,
                        "DELETE",
                      );
                      setPersonal(undefined);
                    })
                  }
                />
              </View>
            </>
          )}
        </Card>
      </Section>
      <Section title="Members">
        <Card list>
          {members.data?.map((person) => (
            <Row
              key={person.id}
              left={<Avatar person={person} size={32} />}
              title={person.name}
              detail={person.role === "OWNER" ? "Owner" : "Member"}
              onPress={() => {
                setMember(person);
                setMemberName(person.name);
                setRemoving(false);
              }}
            />
          ))}
        </Card>
      </Section>
      <Section
        title="Danger zone"
        detail="Deleting a circle removes all of its content."
      >
        <Button
          kind="danger"
          label="Delete circle"
          onPress={() => setDeleting(true)}
        />
      </Section>
      <Notice message={action.error || members.error || invites.error} />
      {member && (
        <Sheet title="Manage member" close={() => setMember(undefined)}>
          <Field
            label="Display name"
            value={memberName}
            onChangeText={setMemberName}
            maxLength={80}
          />
          <Button
            full
            kind="primary"
            label="Save name"
            disabled={action.busy}
            onPress={() =>
              action.run(async () => {
                await action.mutate(
                  `/api/admin/members/${member.id}`,
                  "PATCH",
                  { name: memberName, circleId: circle.id },
                );
                setMember(undefined);
                await reload();
              })
            }
          />
          {member.role !== "OWNER" && (
            <Button
              full
              kind="danger"
              label={removing ? "Confirm removal" : "Remove from circle"}
              disabled={action.busy}
              onPress={() => {
                if (!removing) {
                  setRemoving(true);
                  return;
                }
                void action.run(async () => {
                  await action.mutate(
                    `/api/admin/members/${member.id}`,
                    "DELETE",
                    { circleId: circle.id },
                  );
                  setMember(undefined);
                });
              }}
            />
          )}
          <Notice message={action.error} />
        </Sheet>
      )}
      {deleting && (
        <Sheet title="Delete this circle?" close={() => setDeleting(false)}>
          <T color={c.muted}>
            All circle content will be deleted. Enter the circle name to
            confirm.
          </T>
          <Field
            label="Circle name confirmation"
            value={confirmation}
            onChangeText={setConfirmation}
          />
          <Notice message={action.error} />
          <Button
            full
            kind="danger"
            label="Delete circle"
            disabled={confirmation !== circle.name || action.busy}
            onPress={() =>
              action.run(async () => {
                await action.mutate(`/api/circles/${circle.id}`, "PATCH", {
                  action: "delete",
                  confirmation,
                });
                await reload();
                go("/circles");
              })
            }
          />
        </Sheet>
      )}
    </>
  );
}

export function Banners() {
  const { boot, circle } = useApp();
  const { data, error } = useResource<BannerSnapshot>(
    boot?.superAdmin ? "/api/superadmin/banners" : null,
  );
  const action = useAction();
  const [editing, setEditing] = useState<Banner | "new">();
  const [message, setMessage] = useState("");
  const [color, setColor] = useState("#f5a4c3");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [dismissible, setDismissible] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const zone = circle?.timeZone ?? "America/Phoenix";
  function localTime(date: string) {
    const parts = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(date));
    return parts.replace(" ", "T");
  }
  function open(value: Banner | "new") {
    setEditing(value);
    setDeleting(false);
    setMessage(value === "new" ? "" : value.message);
    setColor(value === "new" ? "#f5a4c3" : value.color);
    setDismissible(value === "new" || value.dismissible);
    setStartsAt(
      localTime(value === "new" ? new Date().toISOString() : value.startsAt),
    );
    setEndsAt(
      localTime(
        value === "new"
          ? new Date(Date.now() + 86400000).toISOString()
          : value.endsAt,
      ),
    );
  }
  if (!boot?.superAdmin)
    return <Notice message="This page is for the app administrator." />;
  return (
    <>
      <Heading
        title="Announcements"
        action={
          <Button
            kind="primary"
            label="New announcement"
            onPress={() => open("new")}
          />
        }
      />
      {!data ? (
        <Loading error={error} />
      ) : (
        data.banners.map((banner) => (
          <Card key={banner.id}>
            <T>{banner.message}</T>
            <T size={12} color={c.muted}>
              {new Date(banner.startsAt).toLocaleString()} to{" "}
              {new Date(banner.endsAt).toLocaleString()}
            </T>
            <Button
              compact
              kind="outline"
              label="Edit"
              onPress={() => open(banner)}
            />
          </Card>
        ))
      )}
      {editing && (
        <Sheet title="Announcement" close={() => setEditing(undefined)}>
          <Field
            label="Message"
            multiline
            maxLength={500}
            value={message}
            onChangeText={setMessage}
          />
          <Field
            label="Color"
            value={color}
            onChangeText={setColor}
            autoCapitalize="none"
          />
          <Field
            label={`Starts (${zone}, YYYY-MM-DDTHH:mm)`}
            value={startsAt}
            onChangeText={setStartsAt}
          />
          <Field
            label={`Ends (${zone}, YYYY-MM-DDTHH:mm)`}
            value={endsAt}
            onChangeText={setEndsAt}
          />
          <Row
            title="Allow dismissal"
            right={
              <Toggle
                label="Allow dismissal"
                value={dismissible}
                onValueChange={setDismissible}
              />
            }
          />
          <Notice message={action.error} />
          <Button
            full
            label="Save announcement"
            kind="primary"
            disabled={action.busy}
            onPress={() =>
              action.run(async () => {
                await action.mutate(
                  editing === "new"
                    ? "/api/superadmin/banners"
                    : `/api/superadmin/banners/${editing.id}`,
                  editing === "new" ? "POST" : "PATCH",
                  {
                    message,
                    color,
                    startsAt,
                    endsAt,
                    dismissible,
                    timeZone: zone,
                  },
                );
                setEditing(undefined);
              })
            }
          />
          {editing !== "new" && (
            <Button
              full
              kind="danger"
              label={deleting ? "Confirm delete" : "Delete announcement"}
              onPress={() => {
                if (!deleting) {
                  setDeleting(true);
                  return;
                }
                void action.run(async () => {
                  await action.mutate(
                    `/api/superadmin/banners/${editing.id}`,
                    "DELETE",
                  );
                  setEditing(undefined);
                });
              }}
            />
          )}
        </Sheet>
      )}
    </>
  );
}

export function Changelog() {
  const { data, error } = useResource<
    { timestamp: number; title: string; description: string }[]
  >("/api/mobile/changelog");
  return (
    <>
      <Heading title="What's new" />
      {!data ? (
        <Loading error={error} />
      ) : (
        data.map((entry) => (
          <View
            key={entry.timestamp}
            style={{
              gap: 6,
              paddingBottom: 24,
              borderBottomWidth: 1,
              borderBottomColor: c.edge,
            }}
          >
            <T size={12} color={c.muted}>
              {new Date(entry.timestamp).toLocaleDateString(undefined, {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </T>
            <T size={17} weight="600">
              {entry.title}
            </T>
            <T color={c.muted}>{entry.description}</T>
          </View>
        ))
      )}
    </>
  );
}

export function History({
  activity = false,
  embedded = false,
}: {
  activity?: boolean;
  /** Shown inside the Circle tab, under its own title. */
  embedded?: boolean;
}) {
  const { circle } = useApp();
  const today = dateKey(circle?.timeZone ?? browserTimeZone());
  const [day, setDay] = useState(today);
  const { data, error } = useResource<{
    day: string;
    members: SocialMember[];
    updates: {
      id: string;
      userId: string;
      journal: string | null;
      blocker: string | null;
      signal: string;
      createdAt: string;
    }[];
  }>(activity ? null : `/api/mobile/history?day=${day}`);
  const events = useResource<
    {
      id: string;
      summary: string;
      createdAt: string;
      actor: { name: string };
    }[]
  >(activity ? "/api/mobile/activity" : null);
  return (
    <>
      <Heading
        embedded={embedded}
        title={activity ? "Activity log" : "History"}
        action={
          <Button
            compact
            kind="secondary"
            label={activity ? "By day" : "Activity log"}
            onPress={() => go(activity ? "/history" : "/squad?view=log")}
          />
        }
      />
      {activity ? (
        !events.data ? (
          <Loading error={events.error} />
        ) : (
          <Card list>
            {events.data.map((event) => (
              <View key={event.id} style={{ paddingVertical: 12, gap: 2 }}>
                <T color={c.muted}>
                  <T weight="600">{event.actor.name}</T> {event.summary}
                </T>
                <T size={12} color={c.quiet}>
                  {relative(event.createdAt)}
                </T>
              </View>
            ))}
          </Card>
        )
      ) : (
        <>
          <DateStepper value={day} latest={today} change={setDay} />
          {!data ? (
            <Loading error={error} />
          ) : (
            data.members.map((member) => (
              <Card list key={member.id}>
                <View style={[layout.row, { paddingVertical: 12 }]}>
                  <Avatar person={member} size={32} />
                  <T size={15} weight="600">
                    {member.name}
                  </T>
                </View>
                {member.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    onPress={() =>
                      task.proof
                        ? go(`/posts/proof/${task.proof.id}`)
                        : go(`/tasks/${task.id}`)
                    }
                  />
                ))}
                {data.updates
                  .filter((update) => update.userId === member.id)
                  .map((update) => (
                    <Row
                      key={update.id}
                      title={update.journal || update.blocker || "Checked in"}
                      detail={new Date(update.createdAt).toLocaleTimeString()}
                      onPress={() => go(`/posts/check-in/${update.id}`)}
                    />
                  ))}
                {!member.tasks.length &&
                  !data.updates.some(
                    (update) => update.userId === member.id,
                  ) && (
                    <View style={{ paddingVertical: 14 }}>
                      <T size={13} color={c.muted}>
                        No activity this day.
                      </T>
                    </View>
                  )}
              </Card>
            ))
          )}
        </>
      )}
    </>
  );
}

type ScreenData = {
  week: string;
  latest: string;
  history: { week: string; minutes: number }[];
  standings: {
    userId: string;
    name: string;
    dailyAverageMinutes: number | null;
    previousDailyAverageMinutes: number | null;
    mediaId: string | null;
    rank: number | null;
    improvement: number | null;
    topApps: { name: string; minutes: number }[];
  }[];
};
type ReadResult = {
  runId?: string;
  pending?: boolean;
  error?: string;
  reading?: { id: string; dailyAverageMinutes: number };
};
const minutesLabel = (minutes: number) =>
  `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
/** Posts last week's screenshot. The server reads it, then it joins the feed. */
export function ScreenTimeForm({ close }: { close: () => void }) {
  const { circle } = useApp();
  const { data, error } = useResource<ScreenData>("/api/mobile/screen-time");
  const [ids, setIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [runId, setRunId] = useState<string>();
  const [reading, setReading] = useState<ReadResult["reading"]>();
  const [caption, setCaption] = useState("");
  const [readError, setReadError] = useState("");
  const read = useResource<ReadResult>(
    runId ? `/api/screen-time/read?runId=${runId}` : null,
  );
  const action = useAction();
  useEffect(() => {
    if (!runId) return;
    if (read.data?.reading) {
      setReading(read.data.reading);
      setCaption("");
      setIds([]);
      setRunId(undefined);
      invalidate(["screen-time", "feed"]);
    } else if (read.data?.error) {
      setReadError(read.data.error);
      setRunId(undefined);
    }
  }, [runId, read.data]);
  // Poll only the reading while the screenshot is being read.
  useEffect(() => {
    if (!runId) return;
    const interval = setInterval(
      () => invalidatePath("/api/screen-time/read"),
      3000,
    );
    return () => clearInterval(interval);
  }, [runId]);
  return (
    <Sheet
      title="Post screen time"
      close={close}
      dismissible={!action.busy && !uploading}
    >
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <T size={13} color={c.muted}>
            In Screen Time, choose Week and go back one week. Capture Last
            Week’s Average.
          </T>
          <MediaPicker
            value={ids}
            onBusyChange={setUploading}
            disabled={action.busy || !!runId}
            onChange={(value) => {
              setIds(value);
              setReading(undefined);
              setReadError("");
            }}
            photosOnly
            multiple={false}
          />
          <Field
            label="Caption (optional)"
            value={caption}
            onChangeText={setCaption}
            multiline
            maxLength={500}
            editable={!action.busy && !runId}
          />
          {ids.length > 0 && !uploading && (
            <T size={13} color={c.muted}>
              {screenTimeSharing}
            </T>
          )}
          <Button
            full
            label={
              runId
                ? "Reading screenshot…"
                : action.busy
                  ? "Starting read…"
                  : "Allow AI and post"
            }
            kind="primary"
            disabled={action.busy || uploading || !!runId || !ids.length}
            onPress={() =>
              action.run(async () => {
                setReadError("");
                const result = await action.mutate<ReadResult>(
                  "/api/screen-time/read",
                  "POST",
                  {
                    mediaId: ids[0],
                    caption: caption.trim(),
                    circleId: circle?.id,
                    weekStart: data.latest,
                  },
                );
                if (result.error) throw new Error(result.error);
                setReading(result.reading);
                if (result.reading) {
                  setIds([]);
                  setCaption("");
                }
                setRunId(result.runId);
              })
            }
          />
          {reading && (
            <T weight="600">
              Posted to your circle: {minutesLabel(reading.dailyAverageMinutes)}{" "}
              per day.
            </T>
          )}
          <Notice message={action.error || readError || read.error} />
        </>
      )}
    </Sheet>
  );
}
export function ScreenTime({ initialPost = false }: { initialPost?: boolean }) {
  const [week, setWeek] = useState("");
  const { data, error } = useResource<ScreenData>(
    `/api/mobile/screen-time${week ? `?week=${week}` : ""}`,
  );
  const [visibleScreenshot, setVisibleScreenshot] = useState<string>();
  const [posting, setPosting] = useState(initialPost);
  if (!data) return <Loading error={error} />;
  return (
    <>
      <Heading
        title="Screen time"
        detail="A little more life beyond the screen."
      />
      <DateStepper
        value={data.week}
        latest={data.latest}
        step={7}
        change={setWeek}
      />
      <Card list title="Circle leaderboard">
        {data.standings.map((person) => (
          <View key={person.userId}>
            <Row
              onPress={() => go(`/members/${person.userId}`)}
              title={person.name}
              detail={
                person.improvement == null
                  ? undefined
                  : `${person.improvement >= 0 ? "Down" : "Up"} ${Math.abs(person.improvement)} minutes from last week`
              }
              icon={person.rank === 1 ? Trophy : Smartphone}
              color={person.rank === 1 ? c.amber : c.muted}
              right={
                person.dailyAverageMinutes == null ? (
                  <Badge label="Waiting" />
                ) : (
                  <T weight="600" style={{ fontVariant: ["tabular-nums"] }}>
                    {minutesLabel(person.dailyAverageMinutes)}
                  </T>
                )
              }
            />
            {person.topApps?.length > 0 && (
              <T size={13} color={c.muted}>
                {person.topApps
                  .map((app) => `${app.name} · ${minutesLabel(app.minutes)}`)
                  .join(", ")}
              </T>
            )}
            {person.mediaId && (
              <Button
                compact
                kind="plain"
                label={`View ${person.name}’s screenshot`}
                onPress={() =>
                  setVisibleScreenshot(person.mediaId ?? undefined)
                }
              />
            )}
          </View>
        ))}
      </Card>
      {visibleScreenshot && (
        <Sheet
          title="Screen Time screenshot"
          close={() => setVisibleScreenshot(undefined)}
        >
          <Attachments ids={[visibleScreenshot]} />
        </Sheet>
      )}
      {data.week === data.latest && (
        <Button
          kind="primary"
          icon={Smartphone}
          label="Post last week’s screenshot"
          onPress={() => setPosting(true)}
        />
      )}
      {posting && <ScreenTimeForm close={() => setPosting(false)} />}
      <Section title="Your recent weeks">
        {data.history.length ? (
          <Card list>
            {data.history.map((item) => (
              <Row
                key={item.week}
                onPress={() => setWeek(item.week)}
                title={`Week of ${new Date(`${item.week}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`}
                right={
                  <T color={c.muted} style={{ fontVariant: ["tabular-nums"] }}>
                    {minutesLabel(item.minutes)}
                  </T>
                }
              />
            ))}
          </Card>
        ) : (
          <Empty icon={Smartphone} title="No reports yet" />
        )}
      </Section>
    </>
  );
}

export function Privacy({ standalone = false }: { standalone?: boolean }) {
  return (
    <>
      <Heading
        embedded={standalone}
        title="Privacy policy"
        detail="Updated December 19, 2026"
      />
      <T color={c.muted}>
        Pickle Balls is a project operated by Zayd Krunz. The app uses account
        information and the content you share to provide tasks, habits, and
        private circles.
      </T>
      <Section title="Signing in">
        <T color={c.muted}>
          Apple lets you share your name and either your email or a private
          relay address. Google or Discord provides your account ID, name, email
          address, verification status, and profile photo. Discord may also
          provide a username. Provider access and refresh tokens are encrypted
          on the server. Linking another sign-in method attaches it to your
          existing account. The app requests basic profile and email access.
        </T>
      </Section>
      <Section title="What you share">
        <T color={c.muted}>
          The app stores tasks, proof, posts, comments, habits, Screen Time
          reports, reactions, and uploads. Circle members can view circle
          content and your profile. Private streaks are visible to their owner.
          People who can view content can save copies. Sign-in email is used for
          account identity and linking.
        </T>
      </Section>
      <Section title="Services and devices">
        <T color={c.muted}>
          Hosting, storage, and network services process uploads, IP addresses,
          browser and device details, and operational logs. Native sign-in
          cookies are stored using the device's secure storage.
        </T>
        <T color={c.muted}>{screenTimeSharing}</T>
        <T color={c.muted}>
          For Sleep, you can choose to send a screenshot and your account ID to
          OpenRouter and its DeepSeek provider to extract time asleep.{" "}
          {sleepSharing}
        </T>
        <T color={c.muted}>{deliveryPrivacy}</T>
        <T color={c.muted}>{observePrivacy}</T>
        <T color={c.muted}>{moderationPrivacy}</T>
        <T color={c.muted}>
          Account information is used to operate the app. Personal information
          is never sold.
        </T>
      </Section>
      <Section title="Your controls">
        <T color={c.muted}>
          Settings lets you disconnect a sign-in method while another remains
          connected, leave a circle, and permanently delete your account after
          transferring or deleting circles you own. Deletion removes the
          profile, linked sign-ins, sessions, and personal content, and queues
          uploaded files for deletion. Review decisions may remain attributed to
          Deleted member, with personal review text removed.
        </T>
        <T color={c.muted}>
          Account and app content are retained while needed to provide the
          service or until deleted. Operational logs and backups may retain
          earlier copies until rotation. Historical records of retired messaging
          and bucket-list features are retained under these same
          account-deletion controls. Deletion cannot remove copies saved by
          other people.
        </T>
        <T color={c.muted}>
          You can revoke access in your provider account settings. Use Pickle
          Balls sign-out or deletion controls to end an existing app session or
          remove the account.
        </T>
      </Section>
      <Section title="Questions">
        <Button
          label="zayd@zaydkrunz.com"
          kind="plain"
          onPress={() => {
            void Linking.openURL("mailto:zayd@zaydkrunz.com");
          }}
        />
      </Section>
      <Button kind="outline" label="Back to app" onPress={() => go("/")} />
    </>
  );
}
