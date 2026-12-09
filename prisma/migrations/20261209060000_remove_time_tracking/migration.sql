BEGIN;

-- Sweep the dedicated prefix, including orphaned and late signed uploads.
INSERT INTO "ObjectDeletion" (key, prefix, "nextAttemptAt", "retryUntil")
VALUES ('timeblock-chat/', true, now(), now() + interval '3 days')
ON CONFLICT (key) DO UPDATE SET prefix = true,
  "nextAttemptAt" = now(), "retryUntil" = now() + interval '3 days';
-- Preserve exact keys as well, including any older nonstandard keys.
INSERT INTO "ObjectDeletion" (key, "retryUntil")
SELECT "objectKey", now() + interval '3 days' FROM "TimeblockChatAttachment"
ON CONFLICT (key) DO UPDATE SET "nextAttemptAt" = now(),
  "retryUntil" = now() + interval '3 days';

DROP TABLE "TimeblockChatAttachment";
DROP TABLE "TimeblockChat";
DROP FUNCTION pb_retired_chat_cleanup();
DROP TABLE "WorkSession";
ALTER TABLE "User" DROP COLUMN "timeblockRoutine";
ALTER TABLE "TaskProof" DROP COLUMN "startedAt", DROP COLUMN "completedAt";
ALTER TABLE "PendingProof" DROP COLUMN "startedAt", DROP COLUMN "completedAt";

CREATE OR REPLACE FUNCTION pb_realtime_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  parent_data jsonb;
  circle_id text;
  peer record;
  resources text[];
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
  row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;

  resources := CASE TG_TABLE_NAME
    WHEN 'Commitment' THEN ARRAY['tasks', 'feed']
    WHEN 'Post' THEN ARRAY['tasks', 'feed', 'comments', 'streaks', 'screen-time']
    WHEN 'TaskProof' THEN ARRAY['tasks', 'feed', 'comments']
    WHEN 'TaskProofReview' THEN ARRAY['tasks', 'feed', 'comments']
    WHEN 'Notification' THEN ARRAY['notifications']
    WHEN 'NotificationPreference' THEN ARRAY['preferences']
    WHEN 'SocialReply' THEN ARRAY['comments', 'feed']
    WHEN 'PostLike' THEN ARRAY['feed']
    WHEN 'BucketItem' THEN ARRAY['bucket-list']
    WHEN 'BucketVote' THEN ARRAY['bucket-list']
    WHEN 'ScreenTimeReading' THEN ARRAY['screen-time']
    WHEN 'ScreenTimeSubmission' THEN ARRAY['screen-time', 'feed']
    WHEN 'ActivityEvent' THEN ARRAY['activity']
    WHEN 'Membership' THEN ARRAY['circles']
    WHEN 'Circle' THEN ARRAY['circles']
    WHEN 'Invite' THEN ARRAY['circles']
    WHEN 'User' THEN ARRAY['profile']
    WHEN 'Streak' THEN ARRAY['streaks', 'feed']
    WHEN 'StreakEntry' THEN ARRAY['streaks', 'feed']
    WHEN 'StreakSchedule' THEN ARRAY['streaks']
    WHEN 'StreakBreak' THEN ARRAY['streaks']
    WHEN 'StreakNudge' THEN ARRAY['streaks']
    WHEN 'StreakEvent' THEN ARRAY['streaks', 'feed']
    ELSE ARRAY['feed']
  END;

  CASE TG_ARGV[0]
    WHEN 'circle' THEN
      PERFORM pb_realtime_invalidate('circle', row_data->>TG_ARGV[1], resources);
    WHEN 'user' THEN
      IF COALESCE(TG_ARGV[2], 'refresh') = 'refresh' THEN
        PERFORM pb_realtime_invalidate('user', row_data->>TG_ARGV[1], resources);
      ELSE
        PERFORM pb_realtime_emit('user', row_data->>TG_ARGV[1], TG_ARGV[2]);
      END IF;
    WHEN 'membership' THEN
      IF TG_OP = 'UPDATE' AND
        (row_data - 'groupReadThrough') = (to_jsonb(OLD) - 'groupReadThrough') THEN
        PERFORM pb_realtime_emit('user', row_data->>'userId', 'messages');
        RETURN NULL;
      END IF;
      PERFORM pb_realtime_invalidate('circle', row_data->>'circleId', resources);
      -- A removed member must refresh too, even though circle fan-out now excludes them.
      PERFORM pb_realtime_invalidate('user', row_data->>'userId', resources);
    WHEN 'conversation' THEN
      PERFORM pb_realtime_emit('circle', row_data->>'circleId', 'messages', row_data->>'id');
      PERFORM pb_realtime_emit('user', row_data->>'userAId', 'messages', row_data->>'id');
      PERFORM pb_realtime_emit('user', row_data->>'userBId', 'messages', row_data->>'id');
    WHEN 'message' THEN
      SELECT "circleId" INTO circle_id FROM "DirectConversation" WHERE id = row_data->>'conversationId';
      PERFORM pb_realtime_emit('circle', circle_id, 'messages', row_data->>'conversationId');
      IF circle_id IS NULL THEN
        PERFORM pb_realtime_emit('user', row_data->>'senderId', 'messages', row_data->>'conversationId');
        PERFORM pb_realtime_emit('user', row_data->>'recipientId', 'messages', row_data->>'conversationId');
      END IF;
    WHEN 'reaction' THEN
      SELECT to_jsonb(m) INTO parent_data FROM "DirectMessage" m WHERE id = row_data->>'messageId';
      SELECT "circleId" INTO circle_id FROM "DirectConversation" WHERE id = parent_data->>'conversationId';
      PERFORM pb_realtime_emit('circle', circle_id, 'messages', parent_data->>'conversationId');
      IF circle_id IS NULL THEN
        PERFORM pb_realtime_emit('user', parent_data->>'senderId', 'messages', parent_data->>'conversationId');
        PERFORM pb_realtime_emit('user', parent_data->>'recipientId', 'messages', parent_data->>'conversationId');
      END IF;
    WHEN 'bucket-vote' THEN
      SELECT "circleId" INTO circle_id FROM "BucketItem" WHERE id = row_data->>'itemId';
      PERFORM pb_realtime_invalidate('circle', circle_id, resources);
    WHEN 'streak', 'streak-child' THEN
      IF TG_ARGV[0] = 'streak' THEN parent_data := row_data;
      ELSE SELECT to_jsonb(s) INTO parent_data FROM "Streak" s WHERE id = row_data->>'streakId';
      END IF;
      IF parent_data->>'visibility' = 'CIRCLE' THEN
        PERFORM pb_realtime_invalidate('circle', parent_data->>'circleId', resources);
      ELSE
        PERFORM pb_realtime_invalidate('user', parent_data->>'userId', resources);
      END IF;
    WHEN 'profile' THEN
      PERFORM pb_realtime_invalidate('user', row_data->>'id', resources);
      IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND
        (NEW.name, NEW.image, NEW.initials) IS DISTINCT FROM (OLD.name, OLD.image, OLD.initials)) THEN
        FOR peer IN SELECT "circleId" FROM "Membership" WHERE "userId" = row_data->>'id' LOOP
          PERFORM pb_realtime_invalidate('circle', peer."circleId", resources);
        END LOOP;
        FOR peer IN SELECT id, "userAId", "userBId" FROM "DirectConversation"
          WHERE "userAId" = row_data->>'id' OR "userBId" = row_data->>'id' LOOP
          PERFORM pb_realtime_emit('user', peer."userAId", 'messages', peer.id);
          PERFORM pb_realtime_emit('user', peer."userBId", 'messages', peer.id);
        END LOOP;
      END IF;
  END CASE;
  RETURN NULL;
END;
$$;

COMMIT;
