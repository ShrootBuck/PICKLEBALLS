import {
  Activity,
  AtSign,
  BellRing,
  CheckCircle2,
  CircleDashed,
  ClockAlert,
  Flame,
  History,
  MessageCircle,
  PencilLine,
  TriangleAlert,
  Trophy,
  Upload,
} from "lucide-react";

export function activityIcon(kind: string) {
  switch (kind) {
    case "MENTIONED":
      return AtSign;
    case "TASK_CREATED":
      return PencilLine;
    case "PROOF_SUBMITTED":
      return Upload;
    case "PROOF_APPROVED":
      return CheckCircle2;
    case "PROOF_CHALLENGED":
      return TriangleAlert;
    case "TASK_MISSED":
      return ClockAlert;
    case "TASK_RENEGOTIATED":
      return History;
    case "CHECK_IN_SET":
      return Activity;
    case "REPLY_POSTED":
    case "INVITE_CREATED":
    case "INVITE_REVOKED":
      return MessageCircle;
    case "STREAK_STARTED":
    case "STREAK_MILESTONE":
    case "STREAK_REMINDER":
      return Flame;
    case "STREAK_RETIRED":
      return Trophy;
    case "STREAK_NUDGE":
      return BellRing;
    default:
      return CircleDashed;
  }
}
