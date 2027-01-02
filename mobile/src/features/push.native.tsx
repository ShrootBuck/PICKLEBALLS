import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as Notifications from "expo-notifications";
import { useRootNavigationState } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform } from "react-native";

import { request } from "../data/api";
import { notificationPath } from "../data/notification-path";
import { useAction, useApp } from "../data/state";
import { Button, c, go, Notice, T } from "../ui/kit";

const storageKey = "pb.push.installation";
const binarySupportsPush = !isRunningInExpoGo();

if (binarySupportsPush) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function registration(
  action: "status" | "remove" | "refresh" | "register",
  installationKey: string,
  viewerId: string,
  token?: string,
) {
  return request<{ subscribed?: boolean }>("/api/push/native", {
    method: "POST",
    body: { action, installationKey, viewerId, token },
  });
}

async function deviceToken(devicePushToken?: Notifications.DevicePushToken) {
  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error("This build is missing its Expo project ID.");
  const token = await Notifications.getExpoPushTokenAsync({
    projectId,
    devicePushToken,
  });
  return token.data;
}

function mayPresent(permissions: Notifications.NotificationPermissionsStatus) {
  return (
    permissions.granted ||
    permissions.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export async function disconnectPush(viewerId?: string) {
  const key = await SecureStore.getItemAsync(storageKey);
  if (key && viewerId) await registration("remove", key, viewerId);
}

// The saved installation key is private to this device. Keeping it through logout
// lets the same phone opt back in even when Apple continues using the old token.
export function PushSettings() {
  const a = useAction();
  const viewerId = useApp().boot?.viewer?.id;
  const [enabled, setEnabled] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState("");
  useEffect(() => {
    if (!viewerId || !binarySupportsPush) return;
    let mounted = true;
    async function load(id: string) {
      try {
        const key = await SecureStore.getItemAsync(storageKey);
        const permission = await Notifications.getPermissionsAsync();
        const subscribed =
          key && (await registration("status", key, id)).subscribed;
        if (mounted) {
          setEnabled(Boolean(subscribed));
          setBlocked(!mayPresent(permission) && !permission.canAskAgain);
          setStatusError("");
        }
      } catch {
        if (mounted)
          setStatusError(
            "Could not check this device's notification settings.",
          );
      } finally {
        if (mounted) setLoading(false);
      }
    }
    setLoading(true);
    void load(viewerId);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void load(viewerId);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, [viewerId]);
  if (!binarySupportsPush)
    return (
      <T size={13} color={c.muted}>
        Use the Pickle Balls development or TestFlight app to enable push
        notifications.
      </T>
    );
  return (
    <>
      <Button
        kind="outline"
        disabled={a.busy || loading || !viewerId}
        label={
          enabled
            ? "Disable notifications on this device"
            : blocked
              ? "Open notification settings"
              : "Enable notifications on this device"
        }
        onPress={() =>
          a.run(async () => {
            if (!viewerId) return;
            setStatusError("");
            if (enabled) {
              await disconnectPush(viewerId);
              setEnabled(false);
              return;
            }
            if (blocked) {
              await Linking.openSettings();
              return;
            }
            if (Platform.OS === "android")
              await Notifications.setNotificationChannelAsync("activity", {
                name: "Activity",
                importance: Notifications.AndroidImportance.DEFAULT,
              });
            let permission = await Notifications.getPermissionsAsync();
            if (!mayPresent(permission))
              permission = await Notifications.requestPermissionsAsync();
            if (!mayPresent(permission)) {
              setBlocked(!permission.canAskAgain);
              throw new Error(
                "Allow notifications in your device settings to receive reminders.",
              );
            }
            let key = await SecureStore.getItemAsync(storageKey);
            if (!key) {
              key = randomUUID();
              await SecureStore.setItemAsync(storageKey, key);
            }
            await registration("register", key, viewerId, await deviceToken());
            setEnabled(true);
          })
        }
      />
      {enabled && blocked && (
        <Button
          kind="plain"
          label="Allow alerts in device settings"
          onPress={() => a.run(() => Linking.openSettings())}
        />
      )}
      <Notice message={a.error || statusError} />
    </>
  );
}

export function PushEvents() {
  const { boot, select, cache, updates } = useApp();
  const navigationKey = useRootNavigationState()?.key;
  const viewerId = boot?.viewer?.id;
  const lastHandled = useRef("");
  const switching = useRef("");
  const [response, setResponse] =
    useState<Notifications.NotificationResponse | null>(null);
  useEffect(() => {
    if (!binarySupportsPush) return;
    const sub =
      Notifications.addNotificationResponseReceivedListener(setResponse);
    setResponse(Notifications.getLastNotificationResponse());
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!binarySupportsPush || !viewerId) return;
    let current = true;
    async function sync(id: string, device?: Notifications.DevicePushToken) {
      const key = await SecureStore.getItemAsync(storageKey);
      if (
        !current ||
        !key ||
        !mayPresent(await Notifications.getPermissionsAsync())
      )
        return;
      if (!(await registration("status", key, id)).subscribed || !current)
        return;
      const token = await deviceToken(device);
      if (current) await registration("refresh", key, id, token);
    }
    const syncQuietly = (device?: Notifications.DevicePushToken) => {
      void sync(viewerId, device).catch(() => {});
    };
    syncQuietly();
    const token = Notifications.addPushTokenListener(syncQuietly);
    return () => {
      current = false;
      token.remove();
    };
  }, [viewerId]);
  useEffect(() => {
    if (!binarySupportsPush || !viewerId) return;
    const sub = Notifications.addNotificationReceivedListener(
      (notification) => {
        if (AppState.currentState !== "active") return;
        const data = notification.request.content.data;
        if (data?.recipientId !== viewerId) return;
        const path = notificationPath(data.url);
        const circle = new URL(
          path,
          "https://pickle-balls.com",
        ).searchParams.get("circle");
        updates.push(circle ?? undefined);
      },
    );
    return () => sub.remove();
  }, [viewerId, updates]);
  useEffect(() => {
    if (!response || !boot || !navigationKey) return;
    const { request: received } = response.notification;
    if (lastHandled.current === received.identifier) return;
    const finish = () => {
      lastHandled.current = received.identifier;
      Notifications.clearLastNotificationResponse();
    };
    const data = received.content.data ?? {};
    if (
      !viewerId ||
      data.recipientId !== viewerId ||
      response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
    )
      return finish();
    const path = notificationPath(data.url);
    const url = new URL(path, "https://pickle-balls.com");
    if (url.origin !== "https://pickle-balls.com") return finish();
    const circle = url.searchParams.get("circle");
    if (circle && circle !== boot.activeId) {
      if (!boot.circles.some((item) => item.id === circle)) return finish();
      // Let the keyed native tabs mount before navigating or marking read.
      // A reconnect can also refresh bootstrap while the selection is pending.
      if (switching.current !== received.identifier) {
        switching.current = received.identifier;
        void select(circle).catch(() => {
          if (switching.current === received.identifier) {
            finish();
            go("/notifications");
          }
        });
      }
      return;
    }
    switching.current = "";
    finish();
    go(path);
    if (typeof data.notificationId === "string") {
      void request(
        `/api/notifications/${encodeURIComponent(data.notificationId)}`,
        {
          method: "PATCH",
          circle,
          body: { read: true },
        },
      )
        .then(() => cache.invalidate(["notifications"]))
        .catch(() => {});
    }
  }, [response, boot, navigationKey, viewerId, select, cache]);
  return null;
}
