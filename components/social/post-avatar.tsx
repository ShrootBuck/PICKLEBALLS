"use client";
import Link from "next/link";
import { UserPresence } from "@/components/social/user-presence";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { SocialAuthor } from "@/lib/social-types";

export function PostAvatar({
  author,
  href,
}: {
  author: SocialAuthor;
  href: string;
}) {
  const avatar = (
    <Avatar className="size-10">
      <AvatarImage userId={author.id} src={author.image ?? undefined} alt="" />
      <AvatarFallback>{author.initials}</AvatarFallback>
      <UserPresence userId={author.id} />
    </Avatar>
  );
  return (
    <Link href={href} aria-label={`${author.name}’s profile`}>
      {avatar}
    </Link>
  );
}
