import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { request } from "../data/api";
import { useAction } from "../data/state";
import { Button, Notice } from "../ui/kit";

export async function disconnectPush() {
  if (Platform.OS !== "web" || !("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return;
  await request("/api/push/subscriptions", {
    method: "DELETE",
    body: { endpoint: sub.endpoint },
  });
  await sub.unsubscribe();
}
export function PushSettings() {
  const a = useAction();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker
      .getRegistration("/sw.js")
      .then(async (registration) => {
        const sub = await registration?.pushManager.getSubscription();
        if (sub) {
          const result = await request<{ subscribed: boolean }>(
            `/api/push/subscriptions?endpoint=${encodeURIComponent(sub.endpoint)}`,
          );
          setEnabled(result.subscribed);
        }
      })
      .catch(() => {});
  }, []);
  return (
    <>
      <Button
        kind="outline"
        label={
          enabled
            ? "Disable notifications on this device"
            : "Enable notifications on this device"
        }
        disabled={a.busy}
        onPress={() =>
          a.run(async () => {
            if (enabled) {
              await disconnectPush();
              setEnabled(false);
              return;
            }
            if (Platform.OS === "web") {
              if (!("serviceWorker" in navigator) || !("PushManager" in window))
                throw new Error(
                  "This browser does not support push notifications.",
                );
              const registration =
                await navigator.serviceWorker.register("/sw.js");
              const { publicKey } = await a.mutate<{ publicKey: string }>(
                "/api/push/public-key",
                "GET",
              );
              if (!publicKey)
                throw new Error(
                  "Push notifications are not configured on this server.",
                );
              const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
              const bytes = Uint8Array.from(
                atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
                (ch) => ch.charCodeAt(0),
              );
              const subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: bytes,
              });
              await a.mutate("/api/push/subscriptions", "POST", {
                ...subscription.toJSON(),
                userAgent: navigator.userAgent,
              });
              setEnabled(true);
              return;
            }
            throw new Error(
              "Native push will be available with a distributed development build.",
            );
          })
        }
      />
      <Notice message={a.error} />
    </>
  );
}
