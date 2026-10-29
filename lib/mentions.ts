/** Mentions are ordinary profile links in storage, so older clients keep readable text. */
export type MentionPerson = {
  id: string;
  name: string;
  image: string | null;
  initials: string;
  circleId: string;
};

export type Mention = {
  start: number;
  end: number;
  label: string;
  userId: string;
  circleId: string;
  raw: string;
};

const profilePath = /^\/members\/([\w-]{1,100})\?circle=([\w-]{1,100})$/;
export function mentionTarget(href: string | undefined) {
  const match = href?.match(profilePath);
  return match ? { userId: match[1], circleId: match[2] } : null;
}

export function mentionToken(
  person: Pick<MentionPerson, "id" | "name" | "circleId">,
) {
  const label =
    person.name
      .replace(/[[\]\\\r\n]/g, "")
      .trim()
      .slice(0, 100) || "Member";
  return `[@${label}](/members/${person.id}?circle=${person.circleId})`;
}

export function readMentions(body: string): Mention[] {
  const mentions: Mention[] = [];
  const token =
    /\[@([^\]\r\n]{1,100})\]\((\/members\/[\w-]{1,100}\?circle=[\w-]{1,100})\)/y;
  for (let offset = 0; offset < body.length; offset++) {
    if (body[offset] === "\\") {
      offset++;
      continue;
    }
    if (body[offset] === "`" || body.slice(offset, offset + 3) === "~~~") {
      const marker = body[offset];
      let end = offset + 1;
      while (body[end] === marker) end++;
      const delimiter = body.slice(offset, end);
      const close = body.indexOf(delimiter, end);
      if (close !== -1) {
        offset = close + delimiter.length - 1;
        continue;
      }
      if (delimiter.length >= 3) break;
      offset = end - 1;
      continue;
    }
    if (body[offset] !== "[") continue;
    token.lastIndex = offset;
    const match = token.exec(body);
    if (!match) continue;
    const target = mentionTarget(match[2]);
    if (target)
      mentions.push({
        start: offset,
        end: offset + match[0].length,
        label: `@${match[1]}`,
        raw: match[0],
        ...target,
      });
    offset += match[0].length - 1;
  }
  return mentions;
}

export function mentionDisplay(body: string) {
  const mentions = readMentions(body);
  let text = "";
  let offset = 0;
  const spans = mentions.map((mention) => {
    text += body.slice(offset, mention.start);
    const start = text.length;
    text += mention.label;
    offset = mention.end;
    return { ...mention, start, end: text.length };
  });
  return { text: text + body.slice(offset), spans };
}

export const mentionText = (body: string) => mentionDisplay(body).text;

/** Preserve IDs around an edit; editing a selected name turns it back into ordinary text. */
export function editMentionText(body: string, next: string) {
  const { text, spans } = mentionDisplay(body);
  let start = 0;
  while (
    start < text.length &&
    start < next.length &&
    text[start] === next[start]
  )
    start++;
  let end = text.length;
  let nextEnd = next.length;
  while (
    end > start &&
    nextEnd > start &&
    text[end - 1] === next[nextEnd - 1]
  ) {
    end--;
    nextEnd--;
  }
  const delta = next.length - text.length;
  const kept = spans
    .filter((span) => span.end <= start || span.start >= end)
    .map((span) =>
      span.start >= end
        ? { ...span, start: span.start + delta, end: span.end + delta }
        : span,
    );
  let result = "";
  let offset = 0;
  for (const span of kept) {
    result += next.slice(offset, span.start) + span.raw;
    offset = span.end;
  }
  return result + next.slice(offset);
}

export function mentionQuery(body: string, caret: number) {
  if (caret < 0) return null;
  const { text, spans } = mentionDisplay(body);
  const match = text
    .slice(0, caret)
    .match(/(?:^|[\s([{])@([\p{L}\p{N} ._'’-]{0,60})$/u);
  if (!match) return null;
  const start = caret - match[1].length - 1;
  if (spans.some((span) => span.start === start)) return null;
  // A code delimiter before the query makes this literal text.
  if ((text.slice(0, start).match(/`/g)?.length ?? 0) % 2) return null;
  return { start, end: caret, query: match[1].trim() };
}

export function insertMention(
  body: string,
  start: number,
  end: number,
  person: MentionPerson,
) {
  const { text } = mentionDisplay(body);
  const token = mentionToken(person);
  const next = editMentionText(
    body,
    `${text.slice(0, start)}${token} ${text.slice(end)}`,
  );
  return { value: next, caret: start + mentionText(token).length + 1 };
}
