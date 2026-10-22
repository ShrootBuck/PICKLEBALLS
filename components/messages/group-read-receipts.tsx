"use client";

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { MessageFooter } from "@/components/ui/message";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { DirectPerson } from "@/lib/direct-message-types";

function ReaderAvatar({ person }: { person: DirectPerson }) {
  return (
    <Avatar size="sm" title={person.name}>
      <AvatarImage userId={person.id} src={person.image ?? undefined} alt="" />
      <AvatarFallback>{person.initials || "?"}</AvatarFallback>
    </Avatar>
  );
}

export function GroupReadReceipts({ people }: { people: DirectPerson[] }) {
  if (!people.length) return null;
  const label = `Read up to here by ${new Intl.ListFormat("en").format(people.map((person) => person.name))}`;
  return (
    <MessageFooter className="dm-group-receipts">
      <Popover>
        <PopoverTrigger
          render={<Button variant="ghost" size={null} className="px-1 py-1" />}
          aria-label={label}
          title={label}
        >
          <AvatarGroup aria-hidden="true">
            {people.slice(0, 5).map((person) => (
              <ReaderAvatar key={person.id} person={person} />
            ))}
            {people.length > 5 && (
              <AvatarGroupCount>+{people.length - 5}</AvatarGroupCount>
            )}
          </AvatarGroup>
        </PopoverTrigger>
        <PopoverContent align="end" side="top">
          <PopoverHeader>
            <PopoverTitle>Read up to here</PopoverTitle>
            <PopoverDescription>
              This is the latest message these people have seen.
            </PopoverDescription>
          </PopoverHeader>
          <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto">
            {people.map((person) => (
              <li key={person.id} className="flex min-w-0 items-center gap-2">
                <ReaderAvatar person={person} />
                <span className="min-w-0 break-words">{person.name}</span>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </MessageFooter>
  );
}
