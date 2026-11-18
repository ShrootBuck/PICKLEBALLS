"use client";

import { UserRound } from "lucide-react";
import { AccountSettings } from "@/components/settings/account-settings";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function CirclesAccount({
  userId,
  linkedProviders,
  appleEnabled,
  googleEnabled,
  accountError,
}: {
  userId: string;
  linkedProviders: string[];
  appleEnabled: boolean;
  googleEnabled: boolean;
  accountError?: string;
}) {
  return (
    <Dialog defaultOpen={Boolean(accountError)}>
      <DialogTrigger render={<Button variant="ghost" />}>
        <UserRound data-icon="inline-start" /> Account
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Account settings</DialogTitle>
          <DialogDescription>
            Manage your sign-in and account.
          </DialogDescription>
        </DialogHeader>
        <AccountSettings
          userId={userId}
          showCirclesLink={false}
          linkedProviders={linkedProviders}
          appleEnabled={appleEnabled}
          googleEnabled={googleEnabled}
          accountError={accountError}
        />
      </DialogContent>
    </Dialog>
  );
}
