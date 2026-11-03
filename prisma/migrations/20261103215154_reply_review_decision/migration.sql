BEGIN;

ALTER TABLE "SocialReply" ADD COLUMN "reviewDecision" "ProofReviewDecision";

-- Reviews and their comments were written in the same transaction, so their
-- database-generated timestamps match, even when the comment was later edited.
-- A scalar subquery fails safely if historical data has ambiguous matches.
UPDATE "SocialReply" r SET "reviewDecision" = (
    SELECT a.decision
    FROM "PostApproval" a
    JOIN "PostApprovalState" s ON s.id = a."stateId"
    WHERE a."reviewerId" = r."authorId"
      AND a."createdAt" = r."createdAt"
      AND s."circleId" = r."circleId"
      AND (s."checkInUpdateId" = r."checkInUpdateId"
        OR s."screenTimeSubmissionId" = r."screenTimeSubmissionId"
        OR s."streakEventId" = r."streakEventId")
);

-- Older web processes still write ordinary replies during rolling overlap or
-- application rollback. Preserve the decision on those comments as well.
CREATE FUNCTION set_reply_review_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."reviewDecision" IS NULL THEN
    NEW."reviewDecision" := (
      SELECT a.decision
    FROM "PostApproval" a
    JOIN "PostApprovalState" s ON s.id = a."stateId"
    WHERE a."reviewerId" = NEW."authorId"
      AND a."createdAt" = NEW."createdAt"
      AND s."circleId" = NEW."circleId"
      AND (s."checkInUpdateId" = NEW."checkInUpdateId"
        OR s."screenTimeSubmissionId" = NEW."screenTimeSubmissionId"
        OR s."streakEventId" = NEW."streakEventId")
        AND NEW.body = CASE WHEN a.decision = 'CHALLENGED'
          THEN 'Challenged: ' || a.note ELSE a.note END
    );
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "SocialReply_review_decision"
BEFORE INSERT ON "SocialReply"
FOR EACH ROW EXECUTE FUNCTION set_reply_review_decision();

COMMIT;
