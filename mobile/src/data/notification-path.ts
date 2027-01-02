// Task discussions open directly on iOS. Web links focus the same task
// inside the author's calendar. Preserve the circle for push navigation.
export function notificationPath(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s]/.test(value)
  )
    return "/";
  const url = new URL(value, "https://pickle-balls.com");
  const task = url.searchParams.get("focus");
  if (
    url.pathname.startsWith("/members/") &&
    url.searchParams.get("tab") === "tasks" &&
    task &&
    /^[\w-]+$/.test(task)
  ) {
    const circle = url.searchParams.get("circle");
    return `/tasks/${task}${circle ? `?circle=${encodeURIComponent(circle)}` : ""}`;
  }
  return value;
}
