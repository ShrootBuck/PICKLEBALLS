import { expect, mock, test } from "bun:test";

const first = Promise.withResolvers<string>();
const getCookie = mock(async () => "current")
  .mockImplementationOnce(() => first.promise)
  .mockRejectedValueOnce(new Error("Locked"));
mock.module("@better-auth/expo/client", () => ({ expoClient: () => ({}) }));
mock.module("better-auth/react", () => ({
  createAuthClient: () => ({ getCookie }),
}));
mock.module("expo-secure-store", () => ({}));
mock.module("react-native", () => ({ Platform: { OS: "ios" } }));
mock.module("../modules/pickle-sleep", () => ({ sleepDevice: null }));
mock.module("../src/data/client-release", () => ({
  mobileReleaseHeader: null,
}));
process.env.EXPO_PUBLIC_API_URL = "http://localhost:3317";
const { credentials, clearCredentials, knownCredentials } = await import(
  "../src/data/api"
);

test("a session change retires pending headers, and a failed keychain read retries instead of signing out", async () => {
  const old = credentials("A");
  clearCredentials();
  first.resolve("expired");
  await expect(old).rejects.toThrow("session changed");
  expect(knownCredentials("A")).toBeUndefined();
  await expect(credentials("B")).rejects.toThrow("read your session");
  const [one, two] = await Promise.all([credentials("B"), credentials("B")]);
  expect(one.Cookie).toBe("current");
  expect(two.Cookie).toBe("current");
  expect(getCookie).toHaveBeenCalledTimes(3);
  one["Content-Type"] = "application/json";
  expect(knownCredentials("B")?.["Content-Type"]).toBeUndefined();
  clearCredentials();
  expect(knownCredentials("B")).toBeUndefined();
});
