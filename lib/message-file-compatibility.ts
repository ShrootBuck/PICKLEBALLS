// Keep already-open browsers readable during a rolling deployment. They do not
// know the new f_ attachment kind; preserve their text and explain the refresh.
export function legacyMessageFiles<T>(value: T): T {
  if (Array.isArray(value)) return value.map(legacyMessageFiles) as T;
  if (!value || typeof value !== "object") return value;
  const object = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      legacyMessageFiles(child),
    ]),
  );
  if (
    Array.isArray(object.mediaIds) &&
    object.mediaIds.some((id: string) => id.startsWith("f_"))
  ) {
    object.mediaIds = object.mediaIds.filter(
      (id: string) => !id.startsWith("f_"),
    );
    object.body = [object.body, "A file was shared. Refresh to download it."]
      .filter(Boolean)
      .join("\n");
  }
  return object as T;
}
