export function rewriteExpoSource(source, isHtml, release) {
  const rewritten = source
    .replaceAll("/_expo/", "/_next/static/expo/_expo/")
    .replaceAll("/assets/", "/_next/static/expo/assets/");
  // Keep the existing page-release checks working for Expo's static shell.
  return isHtml && /^[a-f0-9]{40}$/.test(release ?? "")
    ? rewritten.replace("<html ", `<html data-dpl-id="${release}" `)
    : rewritten;
}
