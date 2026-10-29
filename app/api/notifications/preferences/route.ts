import { NextResponse } from "next/server";
import { instrumentRoute } from "@/lib/analytics/route";
import { jsonError, readJson } from "@/lib/api";
import type { NotificationPrefs } from "@/lib/notification-policy";
import {
  getNotificationPrefs,
  notificationPrefsSelect,
} from "@/lib/notifications";
import { getPrisma } from "@/lib/prisma";
import { getRequestMembership, hasSameOrigin } from "@/lib/request";
import { notificationPreferencesSchema } from "@/lib/schemas";

export const runtime = "nodejs";

async function handleGET(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const prefs = await getNotificationPrefs(auth.session.user.id);
  return NextResponse.json({ preferences: prefs });
}

async function handlePUT(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }
  const auth = await getRequestMembership(request.headers);
  if (!auth) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  try {
    const parsed = notificationPreferencesSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid preferences." },
        { status: 400 },
      );
    }
    const preferences: NotificationPrefs =
      await getPrisma().notificationPreference.upsert({
        where: { userId: auth.session.user.id },
        update: parsed.data,
        create: { userId: auth.session.user.id, ...parsed.data },
        select: notificationPrefsSelect,
      });
    return NextResponse.json({ preferences });
  } catch (error) {
    return jsonError(error);
  }
}

export const GET = instrumentRoute("/api/notifications/preferences", handleGET);
export const PUT = instrumentRoute("/api/notifications/preferences", handlePUT);
