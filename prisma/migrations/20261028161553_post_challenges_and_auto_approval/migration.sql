BEGIN;

-- AlterTable
ALTER TABLE "PostApproval" ADD COLUMN     "decision" "ProofReviewDecision" NOT NULL DEFAULT 'APPROVED';

-- AlterTable
ALTER TABLE "PostApprovalState" ADD COLUMN     "autoApprovedAt" TIMESTAMP(3),
ADD COLUMN     "challenged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reviewStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "TaskProof" ADD COLUMN     "autoApprovedAt" TIMESTAMP(3);

-- Preserve the age of existing evidence, including replaced screen-time readings.
UPDATE "PostApprovalState" s SET "reviewStartedAt" = p."createdAt"
FROM "CheckInUpdate" p WHERE s."checkInUpdateId" = p.id;
UPDATE "PostApprovalState" s SET "reviewStartedAt" = p."createdAt"
FROM "StreakEvent" p WHERE s."streakEventId" = p.id;
UPDATE "PostApprovalState" s SET "reviewStartedAt" = p."updatedAt"
FROM "ScreenTimeSubmission" p WHERE s."screenTimeSubmissionId" = p.id;

-- Old screen-time writers already increment revision through the existing
-- trigger. Reset all new metadata there too, without requiring a new writer.
CREATE FUNCTION pb_guard_post_review_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.revision IS DISTINCT FROM OLD.revision THEN
    NEW.challenged := false;
    NEW."autoApprovedAt" := NULL;
    NEW."reviewStartedAt" := CURRENT_TIMESTAMP;
  ELSIF OLD.challenged THEN
    NEW.challenged := true;
  END IF;
  IF NEW.challenged THEN
    NEW.approved := false;
    NEW."autoApprovedAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_post_review_state BEFORE UPDATE ON "PostApprovalState"
FOR EACH ROW EXECUTE FUNCTION pb_guard_post_review_state();

-- Reject stale approvals even from older servers during overlap or rollback.
-- Challenge records are never active votes, so old readers cannot count them.
CREATE FUNCTION pb_guard_post_review_vote() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state "PostApprovalState";
BEGIN
  SELECT * INTO state FROM "PostApprovalState" WHERE id = NEW."stateId" FOR UPDATE;
  IF state.challenged OR state.approved OR state.revision <> NEW.revision THEN
    RAISE EXCEPTION 'This post changed or already has a verdict.';
  END IF;
  IF NEW.decision = 'CHALLENGED' THEN NEW.active := false; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_post_review_vote BEFORE INSERT ON "PostApproval"
FOR EACH ROW EXECUTE FUNCTION pb_guard_post_review_vote();

COMMIT;
