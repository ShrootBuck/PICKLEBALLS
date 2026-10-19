import { ArrowLeft, Mail } from "lucide-react";
import Link from "next/link";
import { SupportWorkspace } from "@/components/support/support-workspace";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getPageSession } from "@/lib/request";
import { supportList } from "@/lib/support";
import { supportEmail } from "@/lib/support-types";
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
              Can't sign in, found a problem, or have a question? You can always
              reach us by email.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a
              href={`mailto:${supportEmail}`}
              className={buttonVariants({ variant: "outline" })}
            >
              <Mail data-icon="inline-start" />
              {supportEmail}
            </a>
          </CardContent>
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
