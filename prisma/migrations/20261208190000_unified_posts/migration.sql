-- Every feed item becomes a Post. Proofs, check-ins, streak milestones and
-- screen time keep their detail rows, which now share the post's id. Comments,
-- likes and approvals point at the post. Proof reviews join the same approval
-- system as every other post, and their notes become comments.
--
-- Legacy columns and tables stay until the contract migration so it can copy
-- anything an older process writes during the rollout. Every backfill below is
-- idempotent for the same reason.
BEGIN;

CREATE TYPE "PostKind" AS ENUM ('PROOF', 'CHECK_IN', 'STREAK', 'SCREEN_TIME');

CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "kind" "PostKind" NOT NULL,
    "circleId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" VARCHAR(5000),
    "mediaIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewStatus" "ProofReviewStatus" NOT NULL DEFAULT 'PENDING',
    "requiredApprovals" INTEGER NOT NULL,
    "reviewStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "autoApprovedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Post_valid_counts" CHECK ("requiredApprovals" >= 0 AND "revision" >= 0)
);

ALTER TABLE "PostApproval" ADD COLUMN "postId" TEXT,
ALTER COLUMN "stateId" DROP NOT NULL;
ALTER TABLE "PostLike" ADD COLUMN "postId" TEXT;
ALTER TABLE "SocialReply" ADD COLUMN "postId" TEXT;

-- New rows keep author and circle on the post only.
ALTER TABLE "CheckInUpdate" ALTER COLUMN "userId" DROP NOT NULL,
ALTER COLUMN "circleId" DROP NOT NULL;
ALTER TABLE "StreakEvent" ALTER COLUMN "userId" DROP NOT NULL,
ALTER COLUMN "circleId" DROP NOT NULL;
ALTER TABLE "TaskProof" ALTER COLUMN "ownerId" DROP NOT NULL,
ALTER COLUMN "circleId" DROP NOT NULL;

-- New comments and likes name only a post. Both target lists still require one.
ALTER TABLE "SocialReply" DROP CONSTRAINT "SocialReply_single_target";
-- Legacy rows keep their old target alongside postId until the contract
-- release, but new targets stay exclusive.
ALTER TABLE "SocialReply" ADD CONSTRAINT "SocialReply_has_target" CHECK (
  num_nonnulls("postId", "commitmentId", "bucketItemId", "checkInId", "checkInUpdateId", "proofId", "reviewId", "streakEventId", "screenTimeSubmissionId") >= 1
  AND num_nonnulls("postId", "commitmentId", "bucketItemId") <= 1
);
ALTER TABLE "PostLike" DROP CONSTRAINT "PostLike_single_target";
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_has_target" CHECK (
  num_nonnulls("postId", "replyId", "proofId", "checkInUpdateId", "reviewId", "streakEventId", "screenTimeSubmissionId") >= 1
  AND num_nonnulls("postId", "replyId") <= 1
);

-- These triggers maintained PostApprovalState from detail rows. Review state now
-- lives on Post and is maintained by the application.
DROP TRIGGER initialize_post_approvals ON "CheckInUpdate";
DROP TRIGGER initialize_post_approvals ON "StreakEvent";
DROP TRIGGER initialize_post_approvals ON "ScreenTimeSubmission";
DROP TRIGGER reset_screen_time_approvals ON "ScreenTimeSubmission";
DROP TRIGGER lower_post_approvals ON "Membership";
DROP TRIGGER guard_post_review_vote ON "PostApproval";
DROP TRIGGER "SocialReply_review_decision" ON "SocialReply";
-- Detail rows no longer carry a circle. Post changes refresh the same resources.
DROP TRIGGER realtime_change ON "TaskProof";
DROP TRIGGER realtime_change ON "CheckInUpdate";
DROP TRIGGER realtime_change ON "StreakEvent";

-- Private streaks never post. Nothing creates these rows; remove any strays so
-- they cannot surface in the circle feed as posts.
DELETE FROM "StreakEvent" e USING "Streak" s
WHERE s.id = e."streakId" AND s.visibility <> 'CIRCLE';

-- Posts from proofs. The task's saved target is the proof's target.
INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "mediaIds", "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt", "autoApprovedAt", revision)
SELECT p.id, 'PROOF', p."circleId", p."ownerId", p."ownerNote", p."mediaIds", p."submittedAt",
  p."reviewStatus",
  COALESCE(c."requiredApprovals",
    GREATEST((SELECT count(*) FROM "Membership" m WHERE m."circleId" = p."circleId")::integer - 1, 0)),
  p."submittedAt", p."autoApprovedAt", 0
FROM "TaskProof" p
JOIN "Commitment" c ON c.id = p."commitmentId"
WHERE p."ownerId" IS NOT NULL AND p."circleId" IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- Posts from check-ins. Mood check-ins have a journal, older ones a note.
INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "mediaIds", "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt", "autoApprovedAt", revision)
SELECT u.id, 'CHECK_IN', u."circleId", u."userId",
  left(CASE WHEN u.journal IS NOT NULL AND u.blocker IS NOT NULL
    THEN u.journal || E'\n\n' || u.blocker
    ELSE COALESCE(u.journal, u.blocker) END, 5000),
  u."mediaIds", u."createdAt",
  CASE WHEN s.challenged THEN 'CHALLENGED' WHEN s.approved THEN 'APPROVED' ELSE 'PENDING' END::"ProofReviewStatus",
  COALESCE(s."requiredApprovals",
    GREATEST((SELECT count(*) FROM "Membership" m WHERE m."circleId" = u."circleId")::integer - 1, 0)),
  COALESCE(s."reviewStartedAt", u."createdAt"), s."autoApprovedAt", COALESCE(s.revision, 0)
FROM "CheckInUpdate" u
LEFT JOIN "PostApprovalState" s ON s."checkInUpdateId" = u.id
WHERE u."userId" IS NOT NULL AND u."circleId" IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- Discussions on days that predate check-in updates move to a post for that day.
INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt")
SELECT c.id, 'CHECK_IN', c."circleId", c."userId", c.blocker, c."createdAt", 'APPROVED', 0, c."createdAt"
FROM "CheckIn" c
WHERE NOT EXISTS (SELECT 1 FROM "CheckInUpdate" u WHERE u."checkInId" = c.id)
  AND EXISTS (SELECT 1 FROM "SocialReply" r WHERE r."checkInId" = c.id)
ON CONFLICT (id) DO NOTHING;
INSERT INTO "CheckInUpdate" (id, "checkInId", day, signal, "createdAt")
SELECT c.id, c.id, c.day, c.signal, c."createdAt"
FROM "CheckIn" c
WHERE NOT EXISTS (SELECT 1 FROM "CheckInUpdate" u WHERE u."checkInId" = c.id)
  AND EXISTS (SELECT 1 FROM "Post" p WHERE p.id = c.id)
ON CONFLICT (id) DO NOTHING;

-- Posts from circle streak milestones.
INSERT INTO "Post" (id, kind, "circleId", "authorId", "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt", "autoApprovedAt", revision)
SELECT e.id, 'STREAK', e."circleId", e."userId", e."createdAt",
  CASE WHEN s.challenged THEN 'CHALLENGED' WHEN s.approved THEN 'APPROVED' ELSE 'PENDING' END::"ProofReviewStatus",
  COALESCE(s."requiredApprovals",
    GREATEST((SELECT count(*) FROM "Membership" m WHERE m."circleId" = e."circleId")::integer - 1, 0)),
  COALESCE(s."reviewStartedAt", e."createdAt"), s."autoApprovedAt", COALESCE(s.revision, 0)
FROM "StreakEvent" e
LEFT JOIN "PostApprovalState" s ON s."streakEventId" = e.id
WHERE e."userId" IS NOT NULL AND e."circleId" IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- Posts from weekly screen time. The screenshot is the post's media.
INSERT INTO "Post" (id, kind, "circleId", "authorId", "mediaIds", "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt", "autoApprovedAt", revision)
SELECT t.id, 'SCREEN_TIME', t."circleId", t."userId", ARRAY[r."mediaId"], t."submittedAt",
  CASE WHEN s.challenged THEN 'CHALLENGED' WHEN s.approved THEN 'APPROVED' ELSE 'PENDING' END::"ProofReviewStatus",
  COALESCE(s."requiredApprovals",
    GREATEST((SELECT count(*) FROM "Membership" m WHERE m."circleId" = t."circleId")::integer - 1, 0)),
  COALESCE(s."reviewStartedAt", t."submittedAt"), s."autoApprovedAt", COALESCE(s.revision, 0)
FROM "ScreenTimeSubmission" t
JOIN "ScreenTimeReading" r ON r.id = t."readingId"
LEFT JOIN "PostApprovalState" s ON s."screenTimeSubmissionId" = t.id
ON CONFLICT (id) DO NOTHING;

-- Existing post approvals keep their revision and active state.
UPDATE "PostApproval" a
SET "postId" = COALESCE(s."checkInUpdateId", s."streakEventId", s."screenTimeSubmissionId")
FROM "PostApprovalState" s
WHERE s.id = a."stateId" AND a."postId" IS NULL;

-- Proof reviews become approvals. Challenges never count as active approvals.
INSERT INTO "PostApproval" (id, "postId", "reviewerId", revision, active, decision, note, "createdAt")
SELECT r.id, r."proofId", r."reviewerId", 0, r.decision = 'APPROVED', r.decision, COALESCE(r.note, ''), r."createdAt"
FROM "TaskProofReview" r
WHERE EXISTS (SELECT 1 FROM "Post" p WHERE p.id = r."proofId")
ON CONFLICT DO NOTHING;

-- Each proof review's note becomes a verdict comment with the review's id, so
-- links, likes and reports that named the review keep working. Reviews by
-- deleted accounts keep their approval; like other comments, their text goes.
INSERT INTO "SocialReply" (id, "authorId", "circleId", "postId", body, "mediaIds", "reviewDecision", "createdAt", "updatedAt")
SELECT r.id, r."reviewerId", r."circleId", r."proofId", COALESCE(r.note, ''), r."mediaIds", r.decision, r."createdAt", r."createdAt"
FROM "TaskProofReview" r
WHERE r."reviewerId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "Post" p WHERE p.id = r."proofId")
ON CONFLICT (id) DO NOTHING;

-- Verdict comments show their decision as a badge, not a text prefix.
UPDATE "SocialReply"
SET body = substr(body, 13)
WHERE "reviewDecision" = 'CHALLENGED' AND body LIKE 'Challenged: %';

-- Comments move to their post. Replies to a proof review join the proof's thread.
UPDATE "SocialReply"
SET "postId" = COALESCE("proofId", "checkInUpdateId", "streakEventId", "screenTimeSubmissionId")
WHERE "postId" IS NULL
  AND num_nonnulls("proofId", "checkInUpdateId", "streakEventId", "screenTimeSubmissionId") = 1;
UPDATE "SocialReply" r
SET "postId" = v."proofId"
FROM "TaskProofReview" v
WHERE v.id = r."reviewId" AND r."postId" IS NULL;
UPDATE "SocialReply" r
SET "postId" = (
  SELECT u.id FROM "CheckInUpdate" u
  WHERE u."checkInId" = r."checkInId"
  ORDER BY u."createdAt", u.id
  LIMIT 1
)
WHERE r."checkInId" IS NOT NULL AND r."postId" IS NULL;

-- Likes move to their post. A like on a proof review is a like on its comment.
UPDATE "PostLike"
SET "postId" = COALESCE("proofId", "checkInUpdateId", "streakEventId", "screenTimeSubmissionId")
WHERE "postId" IS NULL AND "replyId" IS NULL
  AND num_nonnulls("proofId", "checkInUpdateId", "streakEventId", "screenTimeSubmissionId") = 1;
UPDATE "PostLike" l
SET "replyId" = l."reviewId"
WHERE l."reviewId" IS NOT NULL AND l."replyId" IS NULL
  AND EXISTS (SELECT 1 FROM "SocialReply" r WHERE r.id = l."reviewId");
-- Likes on a deleted account's review have no comment left to belong to.
DELETE FROM "PostLike" WHERE "postId" IS NULL AND "replyId" IS NULL;

-- Reports name one post kind. A report on a review is a report on its comment.
UPDATE "ContentReport" SET "targetKind" = 'post'
WHERE "targetKind" IN ('proof', 'check-in', 'screen-time', 'streak');
UPDATE "ContentReport" SET "targetKind" = 'reply' WHERE "targetKind" = 'review';

-- Video proof reviews waiting to publish use the shared review.
UPDATE "PendingMediaPost"
SET kind = 'post-review',
  input = (input::jsonb - 'proofId') || jsonb_build_object('id', input->>'proofId', 'revision', 0)
WHERE kind = 'proof-review';

CREATE INDEX "Post_circleId_createdAt_id_idx" ON "Post"("circleId", "createdAt" DESC, "id" DESC);
CREATE INDEX "Post_authorId_createdAt_idx" ON "Post"("authorId", "createdAt");
CREATE INDEX "Post_circleId_reviewStatus_idx" ON "Post"("circleId", "reviewStatus");
CREATE INDEX "CheckInUpdate_checkInId_idx" ON "CheckInUpdate"("checkInId");
CREATE UNIQUE INDEX "PostApproval_postId_reviewerId_revision_key" ON "PostApproval"("postId", "reviewerId", "revision");
CREATE INDEX "PostLike_postId_idx" ON "PostLike"("postId");
CREATE UNIQUE INDEX "PostLike_userId_postId_key" ON "PostLike"("userId", "postId");
CREATE INDEX "SocialReply_postId_createdAt_idx" ON "SocialReply"("postId", "createdAt");
CREATE INDEX "TaskProof_commitmentId_idx" ON "TaskProof"("commitmentId");

-- Old-column indexes the application no longer reads.
DROP INDEX "CheckInUpdate_checkInId_createdAt_idx";
DROP INDEX "CheckInUpdate_circleId_createdAt_id_idx";
DROP INDEX "CheckInUpdate_circleId_day_createdAt_idx";
DROP INDEX "CheckInUpdate_userId_day_createdAt_idx";
DROP INDEX "PostApproval_stateId_reviewerId_revision_key";
DROP INDEX "PostLike_checkInUpdateId_idx";
DROP INDEX "PostLike_proofId_idx";
DROP INDEX "PostLike_reviewId_idx";
DROP INDEX "PostLike_screenTimeSubmissionId_idx";
DROP INDEX "PostLike_streakEventId_idx";
DROP INDEX "PostLike_userId_checkInUpdateId_key";
DROP INDEX "PostLike_userId_proofId_key";
DROP INDEX "PostLike_userId_reviewId_key";
DROP INDEX "PostLike_userId_screenTimeSubmissionId_key";
DROP INDEX "PostLike_userId_streakEventId_key";
DROP INDEX "SocialReply_checkInId_createdAt_idx";
DROP INDEX "SocialReply_checkInUpdateId_createdAt_idx";
DROP INDEX "SocialReply_proofId_createdAt_idx";
DROP INDEX "SocialReply_reviewId_createdAt_idx";
DROP INDEX "SocialReply_screenTimeSubmissionId_createdAt_idx";
DROP INDEX "SocialReply_streakEventId_createdAt_idx";
DROP INDEX "StreakEvent_circleId_createdAt_idx";
DROP INDEX "StreakEvent_userId_createdAt_idx";
DROP INDEX "TaskProof_circleId_submittedAt_idx";
DROP INDEX "TaskProof_commitmentId_submittedAt_idx";
DROP INDEX "TaskProof_ownerId_completedAt_idx";
DROP INDEX "TaskProof_ownerId_submittedAt_idx";

ALTER TABLE "Post" ADD CONSTRAINT "Post_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Post" ADD CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TaskProof" ADD CONSTRAINT "TaskProof_id_fkey" FOREIGN KEY ("id") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CheckInUpdate" ADD CONSTRAINT "CheckInUpdate_id_fkey" FOREIGN KEY ("id") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StreakEvent" ADD CONSTRAINT "StreakEvent_id_fkey" FOREIGN KEY ("id") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScreenTimeSubmission" ADD CONSTRAINT "ScreenTimeSubmission_id_fkey" FOREIGN KEY ("id") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SocialReply" ADD CONSTRAINT "SocialReply_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PostApproval" ADD CONSTRAINT "PostApproval_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A detail row and its post are one item. Deleting a task, check-in day,
-- streak or screen-time reading cascades to the detail row; take the post too.
CREATE FUNCTION pb_delete_post_with_detail() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "Post" WHERE id = OLD.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER delete_post_with_detail AFTER DELETE ON "TaskProof"
  FOR EACH ROW EXECUTE FUNCTION pb_delete_post_with_detail();
CREATE TRIGGER delete_post_with_detail AFTER DELETE ON "CheckInUpdate"
  FOR EACH ROW EXECUTE FUNCTION pb_delete_post_with_detail();
CREATE TRIGGER delete_post_with_detail AFTER DELETE ON "StreakEvent"
  FOR EACH ROW EXECUTE FUNCTION pb_delete_post_with_detail();
CREATE TRIGGER delete_post_with_detail AFTER DELETE ON "ScreenTimeSubmission"
  FOR EACH ROW EXECUTE FUNCTION pb_delete_post_with_detail();

-- A new revision restarts review; a challenge is final for its revision.
CREATE FUNCTION pb_guard_post_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.revision IS DISTINCT FROM OLD.revision THEN
    NEW."reviewStatus" := CASE WHEN NEW."requiredApprovals" = 0 THEN 'APPROVED' ELSE 'PENDING' END;
    NEW."autoApprovedAt" := NULL;
    NEW."reviewStartedAt" := CURRENT_TIMESTAMP;
  ELSIF OLD."reviewStatus" = 'CHALLENGED' THEN
    NEW."reviewStatus" := 'CHALLENGED';
  END IF;
  IF NEW."reviewStatus" = 'CHALLENGED' THEN
    NEW."autoApprovedAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_post_review BEFORE UPDATE ON "Post"
  FOR EACH ROW EXECUTE FUNCTION pb_guard_post_review();

-- Verdicts only land on the current revision of a post still under review.
CREATE FUNCTION pb_guard_post_verdict() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE post "Post";
BEGIN
  IF NEW."postId" IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO post FROM "Post" WHERE id = NEW."postId" FOR UPDATE;
  IF post."reviewStatus" <> 'PENDING' OR post.revision <> NEW.revision THEN
    RAISE EXCEPTION 'This post changed or already has a verdict.';
  END IF;
  IF NEW.decision = 'CHALLENGED' THEN NEW.active := false; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_post_verdict BEFORE INSERT ON "PostApproval"
  FOR EACH ROW EXECUTE FUNCTION pb_guard_post_verdict();

CREATE OR REPLACE FUNCTION pb_realtime_change() RETURNS trigger
LANGUAGE plpgsql AS $$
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
    WHEN 'WorkSession' THEN ARRAY['work-sessions']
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
    WHEN 'User' THEN ARRAY['profile', 'timeblock']
    WHEN 'Streak' THEN ARRAY['streaks', 'feed']
    WHEN 'StreakEntry' THEN ARRAY['streaks', 'feed']
    WHEN 'StreakSchedule' THEN ARRAY['streaks']
    WHEN 'StreakBreak' THEN ARRAY['streaks']
    WHEN 'StreakNudge' THEN ARRAY['streaks']
    WHEN 'StreakEvent' THEN ARRAY['streaks', 'feed']
    ELSE ARRAY['feed']
  END;
  IF TG_TABLE_NAME = 'User' AND TG_OP = 'UPDATE' AND
    (to_jsonb(NEW) - 'timeblockRoutine' - 'updatedAt') = (to_jsonb(OLD) - 'timeblockRoutine' - 'updatedAt') THEN
    resources := ARRAY['timeblock'];
  END IF;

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
CREATE TRIGGER realtime_change AFTER INSERT OR DELETE OR UPDATE ON "Post"
  FOR EACH ROW EXECUTE FUNCTION pb_realtime_change('circle', 'circleId');

COMMIT;
