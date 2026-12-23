import * as Linking from "expo-linking";
import {
  ArrowRightLeft,
  Bell,
  Check,
  ClipboardList,
  FileText,
  History,
  LogOut,
  Megaphone,
  Moon,
  ScrollText,
  Settings as SettingsIcon,
  Shield,
  Smartphone,
  Timer,
  Trash2,
  Users,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  availableProviders,
  providerNames,
} from "../../../lib/sign-in-providers";
import type { SocialMember } from "../../../lib/social-types";
import { sourceRepositoryUrl } from "../../../lib/source-code";
import { auth, localPath, signInToDemo, signOut } from "../data/api";
import { useAction, useApp, useResource } from "../data/state";
import { timelapseSupported } from "../data/timelapses";
import { GithubMark } from "../ui/github-mark";
import {
  Avatar,
  Badge,
  Brand,
  Button,
  Card,
  c,
  Empty,
  Field,
  go,
  Heading,
  Loading,
  layout,
  Notice,
  Row,
  radius,
  Section,
  Segmented,
  Sheet,
  Stepper,
  swatches,
  T,
  Toggle,
  useAccent,
} from "../ui/kit";
import { Screen } from "../ui/shell";
import { AppIconPicker } from "./app-icon";
import { feedList, useFeed } from "./feed";
import { disconnectPush, PushSettings } from "./push";
import { Streaks } from "./streaks";
import { TaskRow } from "./tasks";

function DemoSignIn({ close }: { close: () => void }) {
  const { reload } = useApp();
  const a = useAction();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Sheet title="Demo sign-in" close={close}>
      <T color={c.muted}>
        This shared account opens Sunday Studio. Use sample data only. Other
        reviewers can see what you post.
      </T>
      <Field
        label="Username"
        value={username}
        onChangeText={setUsername}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="username"
        maxLength={64}
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="current-password"
        secureTextEntry
        maxLength={128}
      />
      <Notice message={a.error} />
      <Button
        full
        label={a.busy ? "Signing in…" : "Sign in to demo"}
        disabled={a.busy || !username.trim() || !password}
        onPress={() =>
          a.run(async () => {
            await signInToDemo(username, password);
            setPassword("");
            await reload();
          })
        }
      />
    </Sheet>
  );
}

export function SignIn({ inviteToken }: { inviteToken?: string }) {
  const { boot, reload } = useApp();
  const [demoOpen, setDemoOpen] = useState(false);
  const a = useAction();
  const { width } = useWindowDimensions();
  const accent = useAccent();
  const split = width > 800;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        alignItems: "center",
        justifyContent: "center",
        padding: split ? 32 : 16,
      }}
    >
      <View style={{ maxWidth: 920, width: "100%", gap: 24 }}>
        <Brand />
        <View
          style={{
            flexDirection: split ? "row" : "column",
            alignItems: "stretch",
            borderWidth: 1,
            borderColor: c.edge,
            borderRadius: radius.card,
            overflow: "hidden",
            backgroundColor: c.card,
          }}
        >
          <View
            style={{
              flex: split ? 1.2 : undefined,
              minHeight: split ? 380 : 180,
              justifyContent: "flex-end",
              padding: split ? 28 : 20,
            }}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                source={require("../../assets/rose-glass.jpg")}
                resizeMode="cover"
                style={{ width: "100%", height: "100%", opacity: 0.85 }}
              />
            </View>
            <T size={split ? 34 : 28} weight="600">
              Make progress.
            </T>
            <T size={split ? 34 : 28} weight="600" color={accent}>
              Together.
            </T>
          </View>
          <View
            style={{
              flex: split ? 1 : undefined,
              justifyContent: "center",
              gap: 14,
              padding: split ? 32 : 20,
              borderLeftWidth: split ? 1 : 0,
              borderTopWidth: split ? 0 : 1,
              borderColor: c.edge,
            }}
          >
            <View style={{ gap: 4, marginBottom: 6 }}>
              <T size={22} weight="600">
                {inviteToken ? "Join your circle" : "Welcome to Pickle Balls"}
              </T>
              <T color={c.muted}>Your tasks. Your habits. Your people.</T>
            </View>
            {availableProviders(
              Boolean(boot?.providers.apple),
              Boolean(boot?.providers.google),
            ).map((provider) => {
              const signIn = () =>
                a.run(async () => {
                  const result = await auth.signIn.social({
                    provider,
                    callbackURL:
                      Platform.OS === "web"
                        ? inviteToken
                          ? `/join/${inviteToken}`
                          : "/"
                        : Linking.createURL(
                            inviteToken ? `join/${inviteToken}` : "/",
                          ),
                    errorCallbackURL:
                      Platform.OS === "web"
                        ? "/sign-in?error=oauth"
                        : Linking.createURL("sign-in"),
                    requestSignUp: true,
                    ...(inviteToken ? { additionalData: { inviteToken } } : {}),
                  });
                  if (result.error)
                    throw new Error(
                      result.error.message ?? "Sign-in did not finish.",
                    );
                  await reload();
                });
              if (provider === "apple")
                return (
                  <Pressable
                    key={provider}
                    accessibilityRole="button"
                    accessibilityLabel="Continue with Apple"
                    accessibilityState={{ disabled: a.busy }}
                    disabled={a.busy}
                    onPress={signIn}
                    style={{
                      height: 48,
                      backgroundColor: "black",
                      borderColor: c.edge,
                      borderWidth: 1,
                      borderRadius: 24,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Image
                      accessible={false}
                      source={require("../../assets/continue-with-apple.png")}
                      resizeMode="contain"
                      style={{ width: 250, maxWidth: "100%", height: 44 }}
                    />
                  </Pressable>
                );
              return (
                <Button
                  full
                  key={provider}
                  label={`Continue with ${providerNames[provider]}`}
                  kind="outline"
                  disabled={a.busy}
                  onPress={signIn}
                />
              );
            })}
            <Notice message={a.error} />
            <T size={12} color={c.muted}>
              Free to join. Circles are private and invite-only.
            </T>
            <View style={layout.wrap}>
              <Button
                compact
                kind="plain"
                label="Privacy"
                onPress={() => go("/privacy-policy")}
              />
              {!inviteToken && (
                <Button
                  compact
                  kind="plain"
                  label="Demo sign-in"
                  onPress={() => setDemoOpen(true)}
                />
              )}
            </View>
          </View>
        </View>
      </View>
      {demoOpen && <DemoSignIn close={() => setDemoOpen(false)} />}
    </View>
  );
}
export function Circles({
  inviteToken,
  standalone = false,
}: {
  inviteToken?: string;
  /** Shown without a navigation bar, before any circle is chosen. */
  standalone?: boolean;
}) {
  const { boot, select, reload } = useApp();
  const a = useAction();
  const [name, setName] = useState(""),
    [zone, setZone] = useState(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    [link, setLink] = useState(inviteToken ?? "");
  return (
    <>
      {standalone ? (
        <View style={{ gap: 6, paddingHorizontal: 4 }}>
          <Brand />
          <T size={30} weight="600" style={{ marginTop: 12 }}>
            Your circles
          </T>
          <T size={15} color={c.muted}>
            Choose your people. Make progress together.
          </T>
        </View>
      ) : (
        <Heading
          title="Your circles"
          detail="Choose your people. Make progress together."
        />
      )}
      {!!boot?.circles.length && (
        <Card list>
          {boot.circles.map((circle) => (
            <Row
              key={circle.id}
              title={circle.name}
              detail={`${circle.role === "OWNER" ? "Owner" : "Member"} · ${circle.timeZone}`}
              icon={Users}
              right={
                circle.id === boot.activeId ? (
                  <Badge tone="accent" label="Current" />
                ) : undefined
              }
              onPress={() =>
                a.run(async () => {
                  await select(circle.id);
                  go("/");
                })
              }
            />
          ))}
        </Card>
      )}
      {!boot?.demo && (
        <>
          <Card title="Create a circle">
            <Field
              label="Circle name"
              value={name}
              onChangeText={setName}
              maxLength={80}
            />
            <Field
              label="Time zone"
              value={zone}
              onChangeText={setZone}
              autoCapitalize="none"
            />
            <Button
              kind="primary"
              label="Create circle"
              disabled={a.busy || !name.trim()}
              onPress={() =>
                a.run(async () => {
                  const created = await a.mutate<{ id: string }>(
                    "/api/circles",
                    "POST",
                    { name, timeZone: zone },
                  );
                  await reload();
                  await select(created.id);
                  go("/");
                })
              }
            />
          </Card>
          <Card title="Have an invitation?">
            <Field
              label="Invite link"
              placeholder="Paste your invitation"
              value={link}
              onChangeText={setLink}
              autoCapitalize="none"
            />
            <Button
              kind="outline"
              label="Join circle"
              disabled={a.busy || !link.trim()}
              onPress={() =>
                a.run(async () => {
                  const token = link.trim().includes("/join/")
                    ? link.trim().split("/join/")[1].split(/[?#]/)[0]
                    : link.trim();
                  const joined = await a.mutate<{ circleId: string }>(
                    "/api/circles/join",
                    "POST",
                    { token },
                  );
                  await reload();
                  await select(joined.circleId);
                  go("/");
                })
              }
            />
          </Card>
        </>
      )}
      <Notice message={a.error} />
    </>
  );
}
/** A member's page, or yours when `id` is missing (the You tab). */
export function Profile({ id }: { id?: string }) {
  const { boot, circle } = useApp();
  const [tab, setTab] = useState<"posts" | "tasks" | "streaks">("posts");
  const { data, error } = useResource<SocialMember[]>("/api/mobile/members");
  const mine = !id || id === boot?.viewer?.id;
  const member = data?.find((row) => row.id === (id ?? boot?.viewer?.id));
  const feed = useFeed(
    member && tab === "posts"
      ? `memberId=${encodeURIComponent(member.id)}`
      : null,
  );
  const title = !id ? "You" : (member?.name ?? "Member");
  if (!member)
    return (
      <Screen root={!id} title={title}>
        <Loading
          error={
            error ??
            (data ? "This member is no longer in your circle." : undefined)
          }
        />
      </Screen>
    );
  const verified = member.tasks.filter((t) => t.status === "VERIFIED").length;
  return (
    <Screen
      root={!id}
      title={title}
      list={tab === "posts" ? feedList(feed, { mine: true }) : undefined}
    >
      <View style={[layout.row, { gap: 16, paddingHorizontal: 4 }]}>
        <Avatar person={member} size={64} />
        <View style={[layout.flex, { gap: 2 }]}>
          <T size={22} weight="600">
            {member.name}
          </T>
          <T color={c.muted}>
            {member.role === "OWNER" ? "Owner" : "Member"} of {circle?.name}
          </T>
          <T size={13} color={c.muted}>
            {verified}/{member.tasks.length} tasks verified today
          </T>
        </View>
      </View>
      {mine && (
        <>
          <Card list>
            <Row
              icon={Smartphone}
              title="Screen time"
              onPress={() => go("/screen-time")}
            />
            <Row icon={Moon} title="Sleep" onPress={() => go("/sleep")} />
            <Row
              icon={History}
              title="History"
              onPress={() => go("/history")}
            />
            {timelapseSupported && (
              <Row
                icon={Timer}
                title="Timelapses"
                onPress={() => go("/timelapses")}
              />
            )}
          </Card>
          <Card list>
            {circle?.role === "OWNER" && (
              <Row
                icon={Shield}
                title="Owner tools"
                detail="Invites, members and circle settings."
                onPress={() => go("/admin")}
              />
            )}
            {boot?.superAdmin && (
              <Row
                icon={Megaphone}
                title="Announcements"
                onPress={() => go("/superadmin/banners")}
              />
            )}
            <Row
              icon={SettingsIcon}
              title="Settings"
              onPress={() => go("/settings")}
            />
            <Row
              icon={ScrollText}
              title="What's new"
              onPress={() => go("/changelog")}
            />
            <Row
              icon={GithubMark}
              title="Source code"
              detail="Pickle Balls is open source on GitHub."
              onPress={() => void Linking.openURL(sourceRepositoryUrl)}
            />
          </Card>
        </>
      )}
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: "posts", label: "Posts" },
          { value: "tasks", label: "Tasks" },
          { value: "streaks", label: "Streaks" },
        ]}
      />
      {tab === "streaks" ? (
        <Streaks memberId={member.id} />
      ) : tab === "tasks" ? (
        member.tasks.length ? (
          <Card list>
            {member.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onPress={() =>
                  task.proof
                    ? go(`/posts/proof/${task.proof.id}`)
                    : mine
                      ? go(`/?focus=${task.id}`)
                      : go(`/tasks/${task.id}`)
                }
              />
            ))}
          </Card>
        ) : (
          <Empty icon={ClipboardList} title="No tasks today" />
        )
      ) : null}
    </Screen>
  );
}
type Preferences = {
  directMessages: boolean;
  groupMessages: boolean;
  supportReplies: boolean;
  proofsSubmitted: boolean;
  streakReminders: boolean;
  streakWarnings: boolean;
  streakMorningHour: number;
  streakEveningHour: number;
};
export function Settings() {
  const { boot, circle, reload } = useApp();
  const a = useAction();
  const prefs = useResource<{ preferences: Preferences }>(
    "/api/notifications/preferences",
  );
  const [form, setForm] = useState<"delete" | "leave" | "transfer" | null>(
      null,
    ),
    [confirmation, setConfirmation] = useState(""),
    [successor, setSuccessor] = useState("");
  const people = useResource<SocialMember[]>(
    form === "transfer" ? "/api/mobile/members" : null,
  );
  const [accounts, setAccounts] = useState<
    { id: string; providerId: string }[]
  >([]);
  useEffect(() => {
    void auth.listAccounts().then((result) => {
      if (result.data)
        setAccounts(
          result.data.map((item) => ({
            id: item.id,
            providerId: item.providerId,
          })),
        );
    });
  }, []);
  return (
    <>
      <Heading title="Settings" />
      <Section title="Appearance">
        <Card>
          <View style={[layout.row, { justifyContent: "space-between" }]}>
            <T weight="500">Accent color</T>
            <T size={13} color={c.muted}>
              {(boot?.viewer?.primaryColor ?? "pink").replace(/^./, (value) =>
                value.toUpperCase(),
              )}
            </T>
          </View>
          <View style={[layout.wrap, { gap: 4 }]}>
            {Object.entries(swatches).map(([name, color]) => {
              const on = (boot?.viewer?.primaryColor ?? "pink") === name;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} accent color`}
                  accessibilityState={{ selected: on, disabled: a.busy }}
                  disabled={a.busy}
                  style={({ pressed }) => ({
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    borderWidth: 2,
                    borderColor: on ? color : "transparent",
                    padding: 4,
                    opacity: pressed || a.busy ? 0.6 : 1,
                  })}
                  onPress={() =>
                    a.run(async () => {
                      await a.mutate("/api/settings/appearance", "PUT", {
                        primaryColor: name,
                      });
                      await reload();
                    })
                  }
                >
                  <View
                    style={{
                      flex: 1,
                      backgroundColor: color,
                      borderRadius: 14,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {on && (
                      <Check size={14} color={c.onAccent} strokeWidth={3} />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Card>
        <AppIconPicker />
      </Section>
      <Section title="Notifications">
        <Card list>
          <View style={{ paddingVertical: 12, gap: 8 }}>
            <PushSettings />
          </View>
          {prefs.data ? (
            (
              ["proofsSubmitted", "streakReminders", "streakWarnings"] as const
            ).map((key) => {
              const title = {
                proofsSubmitted: "New proof to review",
                streakReminders: "Streak reminders",
                streakWarnings: "Streak warnings",
              }[key];
              return (
                <Row
                  key={key}
                  title={title}
                  right={
                    <Toggle
                      label={title}
                      value={prefs.data?.preferences[key]}
                      disabled={a.busy}
                      onValueChange={(value) =>
                        a.run(async () => {
                          await a.mutate(
                            "/api/notifications/preferences",
                            "PUT",
                            { ...prefs.data?.preferences, [key]: value },
                          );
                        })
                      }
                    />
                  }
                />
              );
            })
          ) : (
            <Loading error={prefs.error} />
          )}
          {prefs.data &&
            (["streakMorningHour", "streakEveningHour"] as const).map((key) => {
              const hour = prefs.data?.preferences[key] ?? 9;
              const set = (next: number) =>
                a.run(async () => {
                  await a.mutate("/api/notifications/preferences", "PUT", {
                    ...prefs.data?.preferences,
                    [key]: next,
                  });
                });
              return (
                <Row
                  key={key}
                  title={
                    key === "streakMorningHour"
                      ? "Morning reminder"
                      : "Evening reminder"
                  }
                  detail={circle?.timeZone}
                  right={
                    <Stepper
                      label={`${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`}
                      previousLabel="Earlier"
                      nextLabel="Later"
                      disabled={a.busy}
                      previous={() => set((hour + 23) % 24)}
                      next={() => set((hour + 1) % 24)}
                    />
                  }
                />
              );
            })}
        </Card>
      </Section>
      {!boot?.demo && (
        <Section title="Connected accounts">
          <Card list>
            {availableProviders(
              Boolean(boot?.providers.apple),
              Boolean(boot?.providers.google),
            ).map((provider) => {
              const connected = accounts.some(
                (account) => account.providerId === provider,
              );
              return (
                <Row
                  key={provider}
                  title={providerNames[provider]}
                  detail={
                    connected ? "Connected" : "Connect another sign-in method"
                  }
                  right={
                    <Button
                      compact
                      kind="outline"
                      label={connected ? "Disconnect" : "Connect"}
                      disabled={a.busy || (connected && accounts.length < 2)}
                      onPress={() =>
                        a.run(async () => {
                          const result = connected
                            ? await auth.unlinkAccount({
                                accountId:
                                  accounts.find(
                                    (account) =>
                                      account.providerId === provider,
                                  )?.id ?? "",
                              })
                            : await auth.linkSocial({
                                provider,
                                callbackURL:
                                  Platform.OS === "web"
                                    ? "/settings"
                                    : Linking.createURL("settings"),
                              });
                          if (result.error)
                            throw new Error(
                              result.error.message ??
                                "Could not update account.",
                            );
                          const fresh = await auth.listAccounts();
                          if (fresh.data) setAccounts(fresh.data);
                        })
                      }
                    />
                  }
                />
              );
            })}
          </Card>
        </Section>
      )}
      <Section title="Account & circle">
        <Card list>
          {boot?.demo ? (
            <Row title="Shared demo" detail="Sunday Studio only" icon={Users} />
          ) : (
            <>
              <Row
                title="Switch circles"
                icon={Users}
                onPress={() => go("/circles")}
              />
              {circle?.role === "OWNER" && (
                <Row
                  title="Circle settings"
                  icon={Shield}
                  onPress={() => go("/admin")}
                />
              )}
              {circle?.role === "OWNER" ? (
                <Row
                  title="Transfer ownership"
                  icon={ArrowRightLeft}
                  onPress={() => setForm("transfer")}
                />
              ) : (
                <Row
                  title="Leave circle"
                  icon={LogOut}
                  onPress={() => setForm("leave")}
                />
              )}
            </>
          )}
          <Row
            title="Safety & moderation"
            icon={Shield}
            onPress={() => go("/safety")}
          />
          <Row title="Privacy" icon={FileText} onPress={() => go("/privacy")} />
          <Row
            title="Sign out"
            icon={LogOut}
            color={c.muted}
            onPress={() =>
              a.run(async () => {
                // Native registration is deleted with the signed-out session.
                if (Platform.OS === "web") await disconnectPush();
                await signOut();
                await reload();
                go("/");
              })
            }
          />
          {!boot?.demo && (
            <Row
              danger
              title="Delete my account"
              icon={Trash2}
              onPress={() => {
                setConfirmation("");
                setForm("delete");
              }}
            />
          )}
        </Card>
      </Section>
      <Notice message={a.error} />
      {form && (
        <Sheet
          title={
            form === "delete"
              ? "Delete your account?"
              : form === "leave"
                ? "Leave this circle?"
                : "Transfer ownership"
          }
          close={() => setForm(null)}
        >
          {form === "transfer" ? (
            people.data
              ?.filter((person) => person.id !== boot?.viewer?.id)
              .map((person) => (
                <Button
                  full
                  key={person.id}
                  label={person.name}
                  kind="outline"
                  selected={successor === person.id}
                  onPress={() => setSuccessor(person.id)}
                />
              ))
          ) : (
            <T color={c.muted}>
              {form === "delete"
                ? "This permanently removes your account and its content. Type DELETE to continue."
                : "You will need a new invitation to rejoin."}
            </T>
          )}
          {form === "delete" && (
            <Field
              label="Confirmation"
              value={confirmation}
              onChangeText={setConfirmation}
              autoCapitalize="characters"
            />
          )}
          <Notice message={a.error} />
          <Button
            full
            kind="danger"
            label="Confirm"
            disabled={
              a.busy ||
              (form === "delete" && confirmation !== "DELETE") ||
              (form === "transfer" && !successor)
            }
            onPress={() =>
              a.run(async () => {
                await a.mutate(
                  form === "delete"
                    ? "/api/account"
                    : `/api/circles/${circle?.id}`,
                  form === "delete" ? "DELETE" : "PATCH",
                  form === "delete"
                    ? { confirmation }
                    : { action: form, successorId: successor },
                );
                if (form === "delete") await auth.signOut();
                setForm(null);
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
export function Notifications() {
  const { data, error } = useResource<{
    notifications: {
      id: string;
      title: string;
      body: string;
      readAt: string | null;
      data: { url?: string } | null;
    }[];
    unreadCount: number;
  }>("/api/notifications");
  const a = useAction();
  const accent = useAccent();
  return (
    <>
      <Heading
        title="Notifications"
        action={
          <Button
            compact
            label="Mark all read"
            disabled={a.busy}
            onPress={() =>
              a.run(async () => {
                await a.mutate("/api/notifications/mark-all-read", "POST", {});
              })
            }
          />
        }
      />
      {!data ? (
        <Loading error={error} />
      ) : data.notifications.length ? (
        <Card list>
          {data.notifications.map((item) => (
            <Row
              key={item.id}
              title={item.title}
              detail={item.body}
              icon={Bell}
              color={item.readAt ? c.muted : accent}
              right={
                item.readAt ? undefined : (
                  <View
                    accessibilityLabel="Unread"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: accent,
                    }}
                  />
                )
              }
              onPress={() =>
                a.run(async () => {
                  await a.mutate(`/api/notifications/${item.id}`, "PATCH", {
                    read: true,
                  });
                  go(localPath(item.data?.url));
                })
              }
            />
          ))}
        </Card>
      ) : (
        <Empty
          icon={Bell}
          title="All caught up."
          detail="Recent notifications will appear here."
        />
      )}
      <Notice message={a.error} />
    </>
  );
}
