import { Host, Picker } from "@expo/ui";
import { LinearGradient } from "expo-linear-gradient";
import * as Linking from "expo-linking";
import {
  ArrowRightLeft,
  Bell,
  Check,
  FileText,
  Info,
  LogOut,
  Megaphone,
  ScrollText,
  Shield,
  Trash2,
  Users,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import {
  availableProviders,
  providerNames,
} from "../../../lib/sign-in-providers";
import type { SocialMember } from "../../../lib/social-types";
import { sourceRepositoryUrl } from "../../../lib/source-code";
import { auth, signInToDemo, signOut } from "../data/api";
import { updateLabel, versionLabel } from "../data/client-release";
import { notificationPath } from "../data/notification-path";
import { type Inbox, optimisticRead } from "../data/optimistic";
import { useAction, useApp, useResource } from "../data/state";
import { GithubMark } from "../ui/github-mark";
import {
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
  Sheet,
  surface,
  swatches,
  T,
  Tabs,
  Toggle,
  useAccent,
  useTheme,
} from "../ui/kit";
import { Skyline } from "../ui/skyline";
import { AppIconPicker } from "./app-icon";
import { disconnectPush, PushSettings } from "./push";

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
        kind="primary"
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
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 20,
        paddingVertical: 38,
      }}
    >
      <View style={{ maxWidth: 440, width: "100%", gap: 24 }}>
        <View
          style={[
            surface,
            { minHeight: 184, padding: 20, justifyContent: "center", gap: 16 },
          ]}
        >
          <Skyline />
          <Image
            accessible={false}
            source={require("../../assets/app-icons/preview-pink.png")}
            style={{ width: 54, height: 54, borderRadius: 14 }}
          />
          <T size={30} weight="700" style={{ letterSpacing: -0.9 }}>
            Pickle Balls
          </T>
        </View>
        <View style={{ gap: 12 }}>
          <View style={{ gap: 6, marginBottom: 10 }}>
            <T size={23} weight="600">
              {inviteToken ? "Join your circle" : "Sign in"}
            </T>
            <T color={c.muted}>
              {inviteToken
                ? "Sign in to accept your invitation."
                : "Set a goal, post proof, and help your friends follow through."}
            </T>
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
                  style={({ pressed }) => ({
                    height: 48,
                    backgroundColor: "black",
                    borderColor: c.edge,
                    borderWidth: 1,
                    borderRadius: radius.control,
                    borderCurve: "continuous",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: a.busy ? 0.45 : pressed ? 0.7 : 1,
                  })}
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
          <T size={13} color={c.muted} style={{ textAlign: "center" }}>
            Free to join. Circles are private and invite-only.
          </T>
          <View style={[layout.wrap, { justifyContent: "center" }]}>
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
      {demoOpen && <DemoSignIn close={() => setDemoOpen(false)} />}
    </ScrollView>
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
const hours = Array.from({ length: 24 }, (_, hour) => hour);

type Preferences = {
  proofsSubmitted: boolean;
  streakReminders: boolean;
  streakWarnings: boolean;
  streakMorningHour: number;
  streakEveningHour: number;
};
type SettingsTab = "account" | "appearance" | "alerts";
const settingsTabs: { value: SettingsTab; label: string }[] = [
  { value: "account", label: "Account" },
  { value: "appearance", label: "Appearance" },
  { value: "alerts", label: "Alerts" },
];

function AccentPicker({
  cell,
  value,
  busy,
  choose,
}: {
  cell: `${number}%`;
  value: string;
  busy: boolean;
  choose: (name: string) => void;
}) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 10 }}>
      {Object.entries(swatches).map(([name, color]) => {
        const on = value === name;
        const label = name[0].toUpperCase() + name.slice(1);
        return (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={`${label} accent color`}
            accessibilityState={{ selected: on, disabled: busy }}
            disabled={busy}
            onPress={() => choose(name)}
            style={({ pressed }) => ({
              width: cell,
              alignItems: "center",
              gap: 4,
              opacity: pressed || (busy && !on) ? 0.6 : 1,
            })}
          >
            <View
              style={{
                padding: 3,
                borderRadius: 21,
                borderWidth: 2,
                borderColor: on ? color : "transparent",
              }}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  backgroundColor: color,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {on && <Check size={17} color={c.onAccent} strokeWidth={3} />}
              </View>
            </View>
            <T
              size={13}
              weight={on ? "600" : "400"}
              color={on ? color : c.muted}
              style={{ textAlign: "center" }}
            >
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Settings() {
  const { width, fontScale } = useWindowDimensions();
  // Align the 16 colors and 8 icons in even rows, with room for each label.
  const available = (Math.min(width, 700) - 68) / Math.max(1, fontScale);
  const cell = available >= 544 ? "12.5%" : available >= 272 ? "25%" : "50%";
  const [tab, setTab] = useState<SettingsTab>("account");
  const { boot, circle, reload, forgetViewer } = useApp();
  const a = useAction();
  const { reduceMotion, accent: tint } = useTheme();
  const accent = boot?.viewer?.primaryColor ?? "pink";
  const lastSolid = useRef("neutral");
  useEffect(() => {
    if (accent !== "rainbow") lastSolid.current = accent;
  }, [accent]);
  const chooseAccent = (primaryColor: string) => {
    if (primaryColor === accent) return;
    void a.run(async () => {
      await a.mutate("/api/settings/appearance", "PUT", { primaryColor });
      await reload();
    });
  };
  const prefs = useResource<{ preferences: Preferences }>(
    tab === "alerts" ? "/api/notifications/preferences" : null,
  );
  const [form, setForm] = useState<"delete" | "leave" | "transfer" | null>(
      null,
    ),
    [confirmation, setConfirmation] = useState(""),
    [successor, setSuccessor] = useState("");
  const people = useResource<SocialMember[]>(
    form === "transfer" ? "/api/mobile/members" : null,
  );
  const candidates = people.data?.filter(
    (person) => person.id !== boot?.viewer?.id,
  );
  const selectedMember = candidates?.find((person) => person.id === successor);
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
      <Tabs fill options={settingsTabs} value={tab} onChange={setTab} />
      {tab === "appearance" && (
        <>
          <Card title="Accent color" list>
            <View style={{ paddingVertical: 12 }}>
              <AccentPicker
                cell={cell}
                value={accent}
                busy={a.busy}
                choose={chooseAccent}
              />
            </View>
            <Row
              title="Rainbow mode"
              detail={
                reduceMotion
                  ? "Color changes pause while Reduce Motion is on."
                  : "Cycle through the accent colors."
              }
              left={
                <LinearGradient
                  colors={[
                    c.pink,
                    c.amber,
                    c.mint,
                    swatches.blue,
                    swatches.violet,
                  ]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ width: 32, height: 32, borderRadius: 16 }}
                />
              }
              right={
                <Toggle
                  label="Rainbow mode"
                  value={accent === "rainbow"}
                  disabled={a.busy}
                  onValueChange={(on) =>
                    chooseAccent(on ? "rainbow" : lastSolid.current)
                  }
                />
              }
            />
          </Card>
          <AppIconPicker cell={cell} />
        </>
      )}
      {tab === "alerts" && (
        <Section title="Notifications">
          <Card list>
            <View style={{ paddingVertical: 12, gap: 8 }}>
              <PushSettings />
            </View>
            {prefs.data ? (
              (
                [
                  "proofsSubmitted",
                  "streakReminders",
                  "streakWarnings",
                ] as const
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
              (["streakMorningHour", "streakEveningHour"] as const).map(
                (key) => {
                  const hour = prefs.data?.preferences[key] ?? 9;
                  const set = (next: number) =>
                    a.run(async () => {
                      await a.mutate("/api/notifications/preferences", "PUT", {
                        ...prefs.data?.preferences,
                        [key]: next,
                      });
                    });
                  const label =
                    key === "streakMorningHour"
                      ? "Morning reminder"
                      : "Evening reminder";
                  return (
                    <Row
                      key={key}
                      title={label}
                      detail={circle?.timeZone?.replaceAll("_", " ")}
                      right={
                        <Host
                          colorScheme="dark"
                          seedColor={tint}
                          matchContents={{ vertical: true }}
                          style={{ width: 104 }}
                        >
                          <Picker
                            accessibilityLabel={label}
                            selectedValue={hour}
                            enabled={!a.busy}
                            onValueChange={set}
                          >
                            {hours.map((h) => (
                              <Picker.Item
                                key={h}
                                value={h}
                                label={`${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`}
                              />
                            ))}
                          </Picker>
                        </Host>
                      }
                    />
                  );
                },
              )}
          </Card>
        </Section>
      )}
      {tab === "account" && (
        <>
          <Section title="Account & circle">
            <Card list>
              {boot?.demo ? (
                <Row
                  title="Shared demo"
                  detail="Sunday Studio only"
                  icon={Users}
                />
              ) : (
                <Row
                  title="Switch circles"
                  detail={circle?.name}
                  icon={Users}
                  onPress={() => go("/circles")}
                />
              )}
              {!boot?.demo && circle?.role === "OWNER" && (
                <Row
                  title="Circle settings"
                  icon={Shield}
                  onPress={() => go("/admin")}
                />
              )}
              {!boot?.demo && circle?.role === "OWNER" && (
                <Row
                  title="Transfer ownership"
                  icon={ArrowRightLeft}
                  onPress={() => {
                    setSuccessor("");
                    setForm("transfer");
                  }}
                />
              )}
              {!boot?.demo && circle?.role !== "OWNER" && (
                <Row
                  title="Leave circle"
                  icon={LogOut}
                  onPress={() => setForm("leave")}
                />
              )}
              <Row
                title="Safety & moderation"
                icon={Shield}
                onPress={() => go("/safety")}
              />
              <Row
                title="Privacy"
                icon={FileText}
                onPress={() => go("/privacy")}
              />
              <Row
                title="Sign out"
                icon={LogOut}
                color={c.muted}
                chevron={false}
                onPress={() =>
                  a.run(async () => {
                    // Native registration is deleted with the signed-out session.
                    if (Platform.OS === "web") await disconnectPush();
                    await signOut();
                    forgetViewer();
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
                        connected
                          ? "Connected"
                          : "Connect another sign-in method"
                      }
                      right={
                        <Button
                          compact
                          kind="outline"
                          label={connected ? "Disconnect" : "Connect"}
                          disabled={
                            a.busy || (connected && accounts.length < 2)
                          }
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
          <Section title="About">
            <Card list>
              <Row
                icon={Info}
                title={versionLabel}
                detail={updateLabel || null}
                chevron={false}
              />
              <Row
                icon={ScrollText}
                title="What's new"
                onPress={() => go("/changelog")}
              />
              <Row
                icon={GithubMark}
                title="Source code"
                onPress={() => void Linking.openURL(sourceRepositoryUrl)}
              />
              {boot?.superAdmin && (
                <Row
                  icon={Megaphone}
                  title="Announcements"
                  onPress={() => go("/superadmin/banners")}
                />
              )}
            </Card>
          </Section>
        </>
      )}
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
            !candidates || people.error ? (
              <Loading error={people.error} />
            ) : candidates.length ? (
              <>
                <T color={c.muted}>Choose the new owner of {circle?.name}.</T>
                {candidates.map((person) => (
                  <Button
                    full
                    key={person.id}
                    label={person.name}
                    kind="outline"
                    selected={successor === person.id}
                    disabled={a.busy}
                    onPress={() => setSuccessor(person.id)}
                  />
                ))}
              </>
            ) : (
              <Empty
                icon={Users}
                title="No other members yet"
                detail="Invite someone to your circle before transferring ownership."
              />
            )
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
          {(form !== "transfer" || (!!candidates?.length && !people.error)) && (
            <Button
              full
              kind="danger"
              label={
                form === "delete"
                  ? "Delete my account"
                  : form === "leave"
                    ? "Leave circle"
                    : "Transfer ownership"
              }
              disabled={
                a.busy ||
                (form === "delete" && confirmation !== "DELETE") ||
                (form === "transfer" && !selectedMember)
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
                  if (form === "delete") {
                    forgetViewer();
                    await auth.signOut();
                  }
                  setForm(null);
                  await reload();
                  go("/circles");
                })
              }
            />
          )}
        </Sheet>
      )}
    </>
  );
}
export function Notifications() {
  const { cache } = useApp();
  const { data, error } = useResource<Inbox>("/api/notifications");
  const a = useAction();
  const accent = useAccent();
  const markRead = (item?: Inbox["notifications"][number]) => {
    let undo: (() => void) | undefined;
    return a.run(
      async () => {
        if (!item?.readAt) {
          undo = optimisticRead(cache, item?.id);
          if (item)
            await a.mutate(`/api/notifications/${item.id}`, "PATCH", {
              read: true,
            });
          else await a.mutate("/api/notifications/mark-all-read", "POST", {});
        }
        if (item) go(notificationPath(item.data?.url));
      },
      () => undo?.(),
    );
  };
  return (
    <>
      <Heading
        title="Notifications"
        action={
          !!data?.unreadCount && (
            <Button
              compact
              label="Mark all read"
              disabled={a.busy}
              onPress={() => markRead()}
            />
          )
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
              onPress={() => markRead(item)}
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
