-- Contract release for unified posts. Generation 4 (web and worker) reads and
-- writes only Post-linked rows, so the legacy columns and tables go. First copy
-- anything a generation 3 process wrote during the rollout, with the same
-- idempotent statements as the expand migration.
BEGIN;

-- Discussions on legacy days without check-in updates get a post for that day.
INSERT INTO "Post" (id, kind, "circleId", "authorId", body, "createdAt",
  "reviewStatus", "requiredApprovals", "reviewStartedAt")
SELECT c.id, 'CHECK_IN', c."circleId", c."userId", c.blocker, c."createdAt", 'APPROVED', 0, c."createdAt"
FROM "CheckIn" c
WHERE NOT EXISTS (SELECT 1 FROM "CheckInUpdate" u WHERE u."checkInId" = c.id)
  AND EXISTS (SELECT 1 FROM "SocialReply" r WHERE r."checkInId" = c.id)
ON CONFLICT (id) DO NOTHING;
INSERT INTO "CheckInUpdate" (id, "checkInId", day, signal)
SELECT c.id, c.id, c.day, c.signal
FROM "CheckIn" c
WHERE NOT EXISTS (SELECT 1 FROM "CheckInUpdate" u WHERE u."checkInId" = c.id)
  AND EXISTS (SELECT 1 FROM "Post" p WHERE p.id = c.id)
ON CONFLICT (id) DO NOTHING;

-- Verdicts written by an older process. They describe the state at the time, so
-- they bypass the guard that rejects verdicts on settled posts.
ALTER TABLE "PostApproval" DISABLE TRIGGER guard_post_verdict;
UPDATE "PostApproval" a
SET "postId" = COALESCE(s."checkInUpdateId", s."streakEventId", s."screenTimeSubmissionId")
FROM "PostApprovalState" s
WHERE s.id = a."stateId" AND a."postId" IS NULL;
INSERT INTO "PostApproval" (id, "postId", "reviewerId", revision, active, decision, note, "createdAt")
SELECT r.id, r."proofId", r."reviewerId", 0, r.decision = 'APPROVED', r.decision, COALESCE(r.note, ''), r."createdAt"
FROM "TaskProofReview" r
WHERE EXISTS (SELECT 1 FROM "Post" p WHERE p.id = r."proofId")
ON CONFLICT DO NOTHING;
ALTER TABLE "PostApproval" ENABLE TRIGGER guard_post_verdict;
-- An older process settled proof only on TaskProof. Posts never move back to
-- pending on their own, so a settled legacy status there is newer.
UPDATE "Post" p
SET "reviewStatus" = t."reviewStatus", "autoApprovedAt" = COALESCE(p."autoApprovedAt", t."autoApprovedAt")
FROM "TaskProof" t
WHERE t.id = p.id AND p."reviewStatus" = 'PENDING' AND t."reviewStatus" <> 'PENDING';
INSERT INTO "SocialReply" (id, "authorId", "circleId", "postId", body, "mediaIds", "reviewDecision", "createdAt", "updatedAt")
SELECT r.id, r."reviewerId", r."circleId", r."proofId",
  CASE WHEN r.decision = 'CHALLENGED' AND r.note LIKE 'Challenged: %' THEN substr(r.note, 13) ELSE COALESCE(r.note, '') END,
  r."mediaIds", r.decision, r."createdAt", r."createdAt"
FROM "TaskProofReview" r
WHERE r."reviewerId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "Post" p WHERE p.id = r."proofId")
ON CONFLICT (id) DO NOTHING;

-- Comments and likes on legacy targets.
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
  JOIN "Post" p ON p.id = u.id
  WHERE u."checkInId" = r."checkInId"
  ORDER BY p."createdAt", u.id
  LIMIT 1
)
WHERE r."checkInId" IS NOT NULL AND r."postId" IS NULL;
-- A legacy like that repeats one the person already has on the post is dropped.
UPDATE "PostLike" l
SET "postId" = COALESCE(l."proofId", l."checkInUpdateId", l."streakEventId", l."screenTimeSubmissionId")
WHERE l."postId" IS NULL AND l."replyId" IS NULL
  AND num_nonnulls(l."proofId", l."checkInUpdateId", l."streakEventId", l."screenTimeSubmissionId") = 1
  AND NOT EXISTS (SELECT 1 FROM "PostLike" k WHERE k."userId" = l."userId"
    AND k."postId" = COALESCE(l."proofId", l."checkInUpdateId", l."streakEventId", l."screenTimeSubmissionId"));
UPDATE "PostLike" l
SET "replyId" = l."reviewId"
WHERE l."reviewId" IS NOT NULL AND l."replyId" IS NULL AND l."postId" IS NULL
  AND EXISTS (SELECT 1 FROM "SocialReply" r WHERE r.id = l."reviewId")
  AND NOT EXISTS (SELECT 1 FROM "PostLike" k WHERE k."userId" = l."userId" AND k."replyId" = l."reviewId");
-- Duplicates, and likes on a deleted account's review, have nothing left to name.
DELETE FROM "PostLike" WHERE "postId" IS NULL AND "replyId" IS NULL;
UPDATE "ContentReport" SET "targetKind" = 'post'
WHERE "targetKind" IN ('proof', 'check-in', 'screen-time', 'streak');
UPDATE "ContentReport" SET "targetKind" = 'reply' WHERE "targetKind" = 'review';
UPDATE "PendingMediaPost"
SET kind = 'post-review',
  input = (input::jsonb - 'proofId') || jsonb_build_object('id', input->>'proofId', 'revision', 0)
WHERE kind = 'proof-review';

-- Approvals belong to posts only.
DELETE FROM "PostApproval" WHERE "postId" IS NULL;
ALTER TABLE "PostApproval" DROP COLUMN "stateId",
ALTER COLUMN "postId" SET NOT NULL;
DROP TABLE "PostApprovalState";
DROP FUNCTION pb_guard_post_review_state();
DROP FUNCTION pb_guard_post_review_vote();
DROP FUNCTION pb_initialize_post_approvals();
DROP FUNCTION pb_lower_post_approvals();
DROP FUNCTION pb_reset_screen_time_approvals();

-- Comments and likes name exactly one target.
ALTER TABLE "SocialReply" DROP CONSTRAINT "SocialReply_has_target";
ALTER TABLE "SocialReply" DROP COLUMN "checkInId", DROP COLUMN "checkInUpdateId",
  DROP COLUMN "proofId", DROP COLUMN "reviewId", DROP COLUMN "streakEventId",
  DROP COLUMN "screenTimeSubmissionId";
ALTER TABLE "SocialReply" ADD CONSTRAINT "SocialReply_single_target"
  CHECK (num_nonnulls("postId", "commitmentId", "bucketItemId") = 1);
ALTER TABLE "PostLike" DROP CONSTRAINT "PostLike_has_target";
ALTER TABLE "PostLike" DROP COLUMN "proofId", DROP COLUMN "checkInUpdateId",
  DROP COLUMN "reviewId", DROP COLUMN "streakEventId", DROP COLUMN "screenTimeSubmissionId";
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_single_target"
  CHECK (num_nonnulls("postId", "replyId") = 1);

-- Proof reviews are approvals and verdict comments now.
DROP TABLE "TaskProofReview";

-- Author, circle, text, media and times live on the post.
ALTER TABLE "TaskProof" DROP COLUMN "ownerId", DROP COLUMN "circleId",
  DROP COLUMN "ownerNote", DROP COLUMN "mediaIds", DROP COLUMN "submittedAt",
  DROP COLUMN "reviewStatus", DROP COLUMN "autoApprovedAt";
ALTER TABLE "CheckInUpdate" DROP COLUMN "userId", DROP COLUMN "circleId",
  DROP COLUMN "blocker", DROP COLUMN "journal", DROP COLUMN "mediaIds",
  DROP COLUMN "createdAt";
ALTER TABLE "StreakEvent" DROP COLUMN "userId", DROP COLUMN "circleId",
  DROP COLUMN "createdAt";
ALTER TABLE "ScreenTimeSubmission" DROP COLUMN "submittedAt";

COMMIT;
