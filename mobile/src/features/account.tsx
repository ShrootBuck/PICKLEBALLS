import * as Linking from "expo-linking";
import {
  Bell,
  Check,
  History,
  LogOut,
  Settings as SettingsIcon,
  Shield,
  Smartphone,
  Users,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
} from "react-native";
import type { SocialMember } from "../../../lib/social-types";
import { auth, localPath } from "../data/api";
import { useAction, useApp, useResource } from "../data/state";
import {
  Brand,
  Button,
  Card,
  c,
  Field,
  go,
  Heading,
  Loading,
  layout,
  Notice,
  Row,
  Section,
  Sheet,
  swatches,
  T,
} from "../ui/kit";
import { Avatar, Feed } from "./feed";
import { disconnectPush, PushSettings } from "./push";
import { Streaks } from "./streaks";
import { TaskRow } from "./tasks";

export function SignIn({ inviteToken }: { inviteToken?: string }) {
  const { boot, reload } = useApp();
  const a = useAction();
  const { width } = useWindowDimensions();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <View style={{ maxWidth: 1000, width: "100%", gap: 30 }}>
        <Brand />
        <View
          style={{
            flexDirection: width > 800 ? "row" : "column",
            gap: 30,
            alignItems: "stretch",
          }}
        >
          <View
            style={{
              flex: width > 800 ? 1.5 : undefined,
              minHeight: 230,
              borderRadius: 25,
              overflow: "hidden",
              justifyContent: "flex-end",
              padding: 22,
            }}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                source={require("../../assets/rose-glass.jpg")}
                resizeMode="cover"
                style={{ width: "100%", height: "100%" }}
              />
            </View>
            <T size={36} weight="700">
              Make progress.
            </T>
            <T size={36} weight="700" color={c.pink}>
              Together.
            </T>
          </View>
          <Card
            style={{
              flex: width > 800 ? 1 : undefined,
              justifyContent: "center",
              gap: 17,
            }}
          >
            <T size={26} weight="700">
              {inviteToken ? "Join your circle" : "Welcome to Pickle Balls"}
            </T>
            <T color={c.muted}>Your tasks. Your habits. Your people.</T>
            {(["google", "discord"] as const)
              .filter(
                (provider) => provider !== "google" || boot?.providers.google,
              )
              .map((provider) => (
                <Button
                  key={provider}
                  label={`Continue with ${provider === "google" ? "Google" : "Discord"}`}
                  kind={provider === "google" ? "primary" : "secondary"}
                  disabled={a.busy}
                  onPress={() =>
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
                        ...(inviteToken
                          ? { additionalData: { inviteToken } }
                          : {}),
                      });
                      if (result.error)
                        throw new Error(
                          result.error.message ?? "Sign-in did not finish.",
                        );
                      await reload();
                    })
                  }
                />
              ))}
            <Notice message={a.error} />
            <T size={12} color={c.muted}>
              Free to join. Circles are private and invite-only.
            </T>
            <Button
              compact
              kind="plain"
              label="Privacy"
              onPress={() => go("/privacy")}
            />
          </Card>
        </View>
      </View>
    </View>
  );
}
export function Circles({ inviteToken }: { inviteToken?: string }) {
  const { boot, select, reload } = useApp();
  const a = useAction();
  const [name, setName] = useState(""),
    [zone, setZone] = useState(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    [link, setLink] = useState(inviteToken ?? "");
  return (
    <>
      <Heading
        title="Your circles"
        detail="Choose your people. Make progress together."
      />
      {boot?.circles.map((circle) => (
        <Card key={circle.id}>
          <Row
            title={circle.name}
            detail={`${circle.role === "OWNER" ? "Owner" : "Member"} · ${circle.timeZone}`}
            icon={Users}
            onPress={() =>
              a.run(async () => {
                await select(circle.id);
                go("/");
              })
            }
          />
        </Card>
      ))}
      <Card>
        <T size={20} weight="600">
          Create a circle
        </T>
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
      <Card>
        <T size={20} weight="600">
          Have an invitation?
        </T>
        <Field
          label="Invite link"
          placeholder="Paste your invitation"
          value={link}
          onChangeText={setLink}
          autoCapitalize="none"
        />
        <Button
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
      <Notice message={a.error} />
    </>
  );
}
export function Profile({ id }: { id?: string }) {
  const { boot, circle } = useApp();
  const [tab, setTab] = useState("posts");
  const { data, error } = useResource<SocialMember[]>("/api/mobile/members");
  const mine = !id || id === boot?.viewer?.id;
  const member = data?.find((row) => row.id === (id ?? boot?.viewer?.id));
  if (!member)
    return (
      <Loading
        error={
          error ??
          (data ? "This member is no longer in your circle." : undefined)
        }
      />
    );
  return (
    <>
      <View style={layout.row}>
        <Avatar person={member} size={64} />
        <View style={layout.flex}>
          <T size={29} weight="700">
            {member.name}
          </T>
          <T color={c.muted}>
            {circle?.name} · {member.role === "OWNER" ? "Owner" : "Member"}
          </T>
        </View>
      </View>
      {mine && (
        <Card>
          <Row
            icon={SettingsIcon}
            title="Settings"
            onPress={() => go("/settings")}
          />
          <Row
            icon={Users}
            title="Your circles"
            onPress={() => go("/circles")}
          />
          <Row
            icon={Smartphone}
            title="Screen time"
            onPress={() => go("/screen-time")}
          />
          <Row icon={History} title="History" onPress={() => go("/history")} />
          {circle?.role === "OWNER" && (
            <Row
              icon={Shield}
              title="Owner tools"
              onPress={() => go("/admin")}
            />
          )}
          {boot?.superAdmin && (
            <Row
              icon={Shield}
              title="Announcements"
              onPress={() => go("/superadmin/banners")}
            />
          )}
          <Row title="What's new" onPress={() => go("/changelog")} />
        </Card>
      )}
      <View style={layout.wrap}>
        {["posts", "tasks", "streaks"].map((value) => (
          <Button
            key={value}
            label={value[0].toUpperCase() + value.slice(1)}
            kind={tab === value ? "primary" : "secondary"}
            onPress={() => setTab(value)}
          />
        ))}
      </View>
      {tab === "posts" ? (
        <Feed memberId={member.id} />
      ) : tab === "streaks" ? (
        <Streaks memberId={member.id} />
      ) : (
        <Card>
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
          {!member.tasks.length && <T color={c.muted}>No current tasks.</T>}
        </Card>
      )}
    </>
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
          <T color={c.muted} size={14}>
            Accent color
          </T>
          <View style={layout.wrap}>
            {Object.entries(swatches).map(([name, color]) => (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityLabel={`${name} accent color`}
                accessibilityState={{
                  selected: boot?.viewer?.primaryColor === name,
                  disabled: a.busy,
                }}
                disabled={a.busy}
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  borderWidth: 2,
                  borderColor:
                    boot?.viewer?.primaryColor === name ? color : "transparent",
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
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {boot?.viewer?.primaryColor === name && (
                    <Check size={16} color={c.bg} />
                  )}
                </View>
              </Pressable>
            ))}
          </View>
          <T size={13} color={c.muted}>
            {boot?.viewer?.primaryColor === "rainbow"
              ? "Rainbow"
              : `${(boot?.viewer?.primaryColor ?? "pink").replace(/^./, (value) => value.toUpperCase())}`}{" "}
            selected
          </T>
        </Card>
      </Section>
      <Section title="Notifications">
        <Card>
          <PushSettings />
          {prefs.data ? (
            (
              ["proofsSubmitted", "streakReminders", "streakWarnings"] as const
            ).map((key) => (
              <Row
                key={key}
                title={
                  {
                    proofsSubmitted: "New proof to review",
                    streakReminders: "Streak reminders",
                    streakWarnings: "Streak warnings",
                  }[key]
                }
                right={
                  <Switch
                    value={prefs.data?.preferences[key]}
                    onValueChange={(value) =>
                      a.run(async () => {
                        await a.mutate(
                          "/api/notifications/preferences",
                          "PUT",
                          { ...prefs.data?.preferences, [key]: value },
                        );
                      })
                    }
                    trackColor={{ true: c.berry, false: c.edge }}
                    thumbColor={c.pink}
                  />
                }
              />
            ))
          ) : (
            <Loading error={prefs.error} />
          )}
          {prefs.data && (
            <View style={layout.wrap}>
              {(["streakMorningHour", "streakEveningHour"] as const).map(
                (key) => (
                  <View key={key} style={{ flex: 1, minWidth: 135, gap: 5 }}>
                    <T size={12} color={c.muted}>
                      {key === "streakMorningHour"
                        ? "Morning hour"
                        : "Evening hour"}{" "}
                      ({circle?.timeZone})
                    </T>
                    <View style={layout.row}>
                      <Button
                        compact
                        label="−"
                        disabled={a.busy}
                        onPress={() =>
                          a.run(async () => {
                            await a.mutate(
                              "/api/notifications/preferences",
                              "PUT",
                              {
                                ...prefs.data?.preferences,
                                [key]:
                                  ((prefs.data?.preferences[key] ?? 9) + 23) %
                                  24,
                              },
                            );
                          })
                        }
                      />
                      <T>{prefs.data?.preferences[key]}</T>
                      <Button
                        compact
                        label="+"
                        disabled={a.busy}
                        onPress={() =>
                          a.run(async () => {
                            await a.mutate(
                              "/api/notifications/preferences",
                              "PUT",
                              {
                                ...prefs.data?.preferences,
                                [key]:
                                  ((prefs.data?.preferences[key] ?? 9) + 1) %
                                  24,
                              },
                            );
                          })
                        }
                      />
                    </View>
                  </View>
                ),
              )}
            </View>
          )}
        </Card>
      </Section>
      <Section title="Connected accounts">
        <Card>
          {(["google", "discord"] as const)
            .filter(
              (provider) => provider !== "google" || boot?.providers.google,
            )
            .map((provider) => {
              const connected = accounts.some(
                (account) => account.providerId === provider,
              );
              return (
                <Row
                  key={provider}
                  title={provider === "google" ? "Google" : "Discord"}
                  detail={
                    connected ? "Connected" : "Connect another sign-in method"
                  }
                  right={
                    <Button
                      compact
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
      <Section title="Account & circle">
        <Card>
          <Row
            title="Switch circles"
            icon={Users}
            onPress={() => go("/circles")}
          />
          {circle?.role === "OWNER" ? (
            <>
              <Row title="Circle settings" onPress={() => go("/admin")} />
              <Button
                label="Transfer ownership"
                onPress={() => setForm("transfer")}
              />
            </>
          ) : (
            <Button label="Leave circle" onPress={() => setForm("leave")} />
          )}
          <Button
            label="Sign out"
            icon={LogOut}
            onPress={() =>
              a.run(async () => {
                await disconnectPush();
                await auth.signOut();
                await reload();
                go("/sign-in");
              })
            }
          />
          <Button
            kind="danger"
            label="Delete my account"
            onPress={() => {
              setConfirmation("");
              setForm("delete");
            }}
          />
          <Button
            kind="plain"
            compact
            label="Privacy"
            onPress={() => go("/privacy")}
          />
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
                  key={person.id}
                  label={person.name}
                  kind={successor === person.id ? "primary" : "secondary"}
                  onPress={() => setSuccessor(person.id)}
                />
              ))
          ) : (
            <T>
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
  return (
    <>
      <Heading
        title="Notifications"
        action={
          <Button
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
        data.notifications.map((item) => (
          <Card key={item.id}>
            <Row
              title={item.title}
              detail={item.body}
              icon={Bell}
              color={item.readAt ? c.muted : c.pink}
              onPress={() =>
                a.run(async () => {
                  await a.mutate(`/api/notifications/${item.id}`, "PATCH", {
                    read: true,
                  });
                  go(localPath(item.data?.url));
                })
              }
            />
          </Card>
        ))
      ) : (
        <Card>
          <T>All caught up.</T>
          <T color={c.muted}>Recent notifications will appear here.</T>
        </Card>
      )}
      <Notice message={a.error} />
    </>
  );
}
