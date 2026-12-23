import type {
  SocialAuthor,
  SocialRecurringTask,
  SocialTask,
} from "@/lib/social-types";
import type { StreakView } from "@/lib/streak-policy";

export type MobileCircle = {
  id: string;
  name: string;
  role: "OWNER" | "MEMBER";
  timeZone: string;
};
export type MobileBootstrap = {
  demo?: boolean;
  viewer: (SocialAuthor & { primaryColor: string }) | null;
  circles: MobileCircle[];
  activeId: string | null;
  providers: { apple?: boolean; google: boolean; discord: boolean };
  superAdmin: boolean;
};
export type MobileToday = {
  day: string;
  tasks: SocialTask[];
  recurring: SocialRecurringTask[];
  streaks: StreakView[];
  verdicts: number;
  screenTimeDue: boolean;
  mood: number | null;
  // Optional while older servers overlap a deployment.
  solo?: boolean;
};

export type SleepBoard = {
  today: string;
  day: string;
  members: {
    userId: string;
    name: string;
    image: string | null;
    initials: string | null;
    minutes: number | null;
  }[];
  history: { day: string; minutes: number | null }[];
  average: number | null;
};
