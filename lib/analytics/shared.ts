/** Shared capture policy. Product content is allowed; credentials never are. */
const credentialKey =
  /password|passwd|secret|token|authorization|cookie|credential|signature|identity[_-]?hash|widget[_-]?session[_-]?id|(^|[_-])api[_-]?key|claimnonce|endpoint|p256dh|^auth$/i;
export function redactSecrets(value: string): string {
  return value
    .replace(
      /\b(postgres(?:ql)?|redis|rediss|mysql):\/\/[^\s"'<>]+/gi,
      "$1://[redacted]",
    )
    .replace(/\b(?:ph[ctx]_)[A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(/\bBearer\s+[^\s"'<>]+/gi, "Bearer [redacted]")
    .replace(
      /(["']?(?:password|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi,
      "$1[redacted]",
    )
    .replace(
      /((?:password|secret|token|api[_-]?key|authorization|signature|code|state)=)[^&\s"'<>]+/gi,
      "$1[redacted]",
    )
    .replace(
      /(https?:\/\/[^\s"'<>]+?)(?:\?[^\s"'<>]*)?(?=\s|$|["'<>])/g,
      (url) => sanitizeUrl(url),
    );
}
export function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value, "https://analytics.invalid");
    url.username = "";
    url.password = "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (credentialKey.test(key) || /^(code|state|invite|key)$/i.test(key))
        url.searchParams.delete(key);
    }
    url.pathname = url.pathname.replace(/(\/join\/)[^/]+/g, "$1[redacted]");
    return value.startsWith("/")
      ? `${url.pathname}${url.search}`
      : url.toString();
  } catch {
    return "[invalid url]";
  }
}
export function sanitizeProperties(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (typeof value === "string") return redactSecrets(value).slice(0, 8_000);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error)
    return {
      name: value.name,
      message: redactSecrets(value.message),
      stack: redactSecrets(value.stack ?? "").slice(0, 16_000),
    };
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
    return "[binary]";
  if (depth > 12) return "[truncated]";
  if (Array.isArray(value))
    return value.slice(0, 50).map((v) => sanitizeProperties(v, depth + 1));
  if (typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 80)
        .map(([k, v]) => [
          k,
          credentialKey.test(k) &&
          !(typeof v === "number" && /tokens$|token_count$/i.test(k))
            ? "[redacted]"
            : sanitizeProperties(v, depth + 1),
        ]),
    );
  return undefined;
}
export function analyticsProperties(
  value: Record<string, unknown>,
): Record<string, unknown> {
  return sanitizeProperties(value) as Record<string, unknown>;
}
export function analyticsEnabled(
  environment: string | undefined,
  enabled: string | undefined,
  test: string | undefined,
) {
  return (
    !test &&
    (enabled === "true" ||
      (environment === "production" && enabled !== "false"))
  );
}
