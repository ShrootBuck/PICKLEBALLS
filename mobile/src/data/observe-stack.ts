// Hermes release stacks include compiled bundle line/column positions. Discard
// messages, function names, paths, query strings and all other stack formats.
export function bundleFrames(error: unknown): string | undefined {
  if (!(error instanceof Error) || typeof error.stack !== "string") return;
  const frames: string[] = [];
  for (const line of error.stack.slice(0, 32768).split("\n").slice(1)) {
    if (!/^\s+at\s/.test(line)) continue;
    const source = line.match(
      /(?:[ /\\(])((?:main\.jsbundle|index\.(?:ios|android)\.bundle)):(\d{1,8}):(\d{1,9})\)?$/,
    );
    if (!source) continue;
    frames.push(`    at anonymous (${source[1]}:${source[2]}:${source[3]})`);
    if (frames.length === 12) break;
  }
  return frames.length ? frames.join("\n") : undefined;
}
