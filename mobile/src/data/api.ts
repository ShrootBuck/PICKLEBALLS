import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { sleepDevice } from "../../modules/pickle-sleep";

const web = Platform.OS === "web";
export const apiOrigin =
  web && typeof window !== "undefined"
    ? window.location.origin
    : (
        process.env.EXPO_PUBLIC_API_URL ??
        (__DEV__
          ? Platform.OS === "android"
            ? "http://10.0.2.2:3000"
            : "http://localhost:3000"
          : "https://pickle-balls.com")
      ).replace(/\/$/, "");
export const auth = createAuthClient({
  baseURL: apiOrigin,
  plugins: [
    expoClient({
      storage: SecureStore,
      scheme: "pickleballs",
      storagePrefix: "pickleballs",
      cookiePrefix: ["pickle-balls", "pb_active_circle"],
      disableCache: true,
    }),
  ],
  fetchOptions: {
    onRequest(ctx) {
      if (
        ctx.method === "POST" &&
        new URL(ctx.url, apiOrigin).pathname === "/api/auth/get-session" &&
        !ctx.body
      ) {
        ctx.headers.set("content-type", "application/json");
        ctx.body = "{}";
      }
    },
  },
  sessionOptions: { refetchInterval: 3600, refetchOnWindowFocus: true },
});
// A screen fires several requests at once, so share one Keychain read among
// them. The short lifetime still picks up sign-in changes almost at once.
let cookieRead: { at: number; value: Promise<string> } | null = null;
export async function signOut() {
  const { error } = await auth.signOut();
  if (error) throw new Error("Could not sign out. Please try again.");
  await sleepDevice?.reconcile(null);
  cookieRead = null;
  known.clear();
}
export async function signInToDemo(username: string, password: string) {
  const { error } = await auth.$fetch("/sign-in/review", {
    method: "POST",
    body: { username: username.trim(), password },
  });
  if (error)
    throw new Error(
      error.status === 429
        ? "Too many attempts. Try again in a minute."
        : error.status === 401
          ? "Check your demo username and password."
          : "Could not open the demo. Please try again.",
    );
  // Expo has saved the new cookie. Do not reuse the cached signed-out read.
  cookieRead = null;
}
function storedCookie() {
  const now = Date.now();
  if (!cookieRead || now - cookieRead.at > 2000)
    cookieRead = { at: now, value: auth.getCookie().catch(() => "") };
  return cookieRead.value;
}
export async function credentials(
  circle?: string | null,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (!web) {
    // Development builds can borrow a local fixture session for simulator work.
    const cookie =
      (await storedCookie()) ||
      (__DEV__ ? process.env.EXPO_PUBLIC_DEV_COOKIE : undefined);
    if (cookie) headers.Cookie = cookie;
    headers.Origin = apiOrigin;
  }
  if (circle) headers["x-pb-circle"] = circle;
  known.set(circle ?? "", headers);
  return headers;
}
const known = new Map<string, Record<string, string>>();
/** The last headers used for a circle, so media can render without a wait. */
export function knownCredentials(circle?: string | null) {
  return known.get(circle ?? "");
}
export async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    circle?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  if (!path.startsWith("/api/")) throw new Error("Invalid API path.");
  const headers = await credentials(options.circle);
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(apiOrigin + path, {
    method: options.method ?? "GET",
    headers,
    credentials: web ? "same-origin" : "omit",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null)
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : `Pickle Balls could not load this request (${response.status}).`,
    );
  return payload as T;
}
export function localPath(value: unknown) {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !/[\\\s]/.test(value)
    ? value
    : "/";
}
export const savedCircle = {
  async read(user: string) {
    const key = `pb.circle.${user}`;
    return web ? localStorage.getItem(key) : SecureStore.getItemAsync(key);
  },
  async write(user: string, id: string) {
    const key = `pb.circle.${user}`;
    if (web) localStorage.setItem(key, id);
    else await SecureStore.setItemAsync(key, id);
  },
};
