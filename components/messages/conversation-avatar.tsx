import { NotebookPen, Users } from "lucide-react";
import { UserPresence } from "@/components/social/user-presence";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { ConversationDetails } from "@/lib/direct-message-types";
import { cn } from "@/lib/utils";

export function ConversationAvatar({
  chat,
  className,
}: {
  chat: ConversationDetails;
  className?: string;
}) {
  if (chat.kind === "group" || chat.isSelf)
    return (
      <span className={cn("dm-group-avatar", className)} aria-hidden="true">
        {chat.kind === "direct" ? <NotebookPen /> : <Users />}
      </span>
    );
  return (
    <Avatar className={cn("dm-avatar", className)}>
      <AvatarImage
        userId={chat.person.id}
        src={chat.person.image ?? undefined}
        alt=""
      />
      <AvatarFallback>{chat.person.initials}</AvatarFallback>
      <UserPresence userId={chat.person.id} />
    </Avatar>
  );
}
