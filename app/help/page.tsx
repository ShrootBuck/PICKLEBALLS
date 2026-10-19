import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { SupportWorkspace } from "@/components/support/support-workspace";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getPageSession } from "@/lib/request";
import { supportList } from "@/lib/support";
export default async function HelpPage() {
  const session = await getPageSession();
  if (!session)
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 p-5">
        <Link
          href="/sign-in"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to sign in
        </Link>
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>Help & feedback</h1>
            </CardTitle>
            <CardDescription>
              Found a problem or have a question? Send us a message in the app.
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Link
              href="/sign-in"
              className="text-sm underline underline-offset-4"
            >
              Sign in to send a message and track replies in the app
            </Link>
          </CardFooter>
        </Card>
      </main>
    );
  const initialList = await supportList(
    { userId: session.user.id, admin: false },
    { filter: "all" },
  );
  return (
    <SupportWorkspace viewerId={session.user.id} initialList={initialList} />
  );
}
