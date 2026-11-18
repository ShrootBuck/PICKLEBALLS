export const providerNames = {
  apple: "Apple",
  google: "Google",
  discord: "Discord",
} as const;

export type SignInProvider = keyof typeof providerNames;

export function availableProviders(apple: boolean, google: boolean) {
  return (["apple", "google", "discord"] as const).filter(
    (provider) =>
      provider === "discord" || (provider === "apple" ? apple : google),
  );
}
