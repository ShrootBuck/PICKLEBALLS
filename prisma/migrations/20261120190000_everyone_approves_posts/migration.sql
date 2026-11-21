BEGIN;

-- Check-ins, screen time and streak posts now need everyone else in the
-- circle, matching task proof. Existing pending posts keep their saved target:
-- requirements never rise after a post exists. Absent members simply leave a
-- post pending in the feed until they review it or auto-approval runs.

CREATE OR REPLACE FUNCTION pb_initialize_post_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needed integer;
BEGIN
  SELECT GREATEST(count(*)::integer - 1, 0) INTO needed FROM "Membership" WHERE "circleId" = NEW."circleId";
  EXECUTE format('INSERT INTO "PostApprovalState" (id, "circleId", "ownerId", %I, "requiredApprovals", approved) VALUES ($1, $2, $3, $4, $5, $6)', TG_ARGV[0])
    USING TG_TABLE_NAME || ':' || NEW.id, NEW."circleId", NEW."userId", NEW.id, needed, needed = 0;
  RETURN NULL;
END;
$$;

-- A replacement screenshot starts a new revision with fresh votes, so it may
-- adopt the current everyone-else target, still capped by the saved one.
CREATE OR REPLACE FUNCTION pb_reset_screen_time_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state_id text; needed integer;
BEGIN
  IF NEW."readingId" IS NOT DISTINCT FROM OLD."readingId" THEN RETURN NULL; END IF;
  SELECT GREATEST(count(*)::integer - 1, 0) INTO needed FROM "Membership" WHERE "circleId" = NEW."circleId";
  UPDATE "PostApprovalState" SET revision = revision + 1,
    "requiredApprovals" = LEAST("requiredApprovals", needed), approved = LEAST("requiredApprovals", needed) = 0
    WHERE "screenTimeSubmissionId" = NEW.id RETURNING id INTO state_id;
  UPDATE "PostApproval" SET active = false WHERE "stateId" = state_id AND active;
  RETURN NULL;
END;
$$;

-- Membership shrinkage lowers pending targets to everyone remaining, never
-- revokes earned votes, and never raises targets on growth.
CREATE OR REPLACE FUNCTION pb_lower_post_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needed integer;
BEGIN
  SELECT GREATEST(count(*)::integer - 1, 0) INTO needed FROM "Membership" WHERE "circleId" = OLD."circleId";
  UPDATE "PostApprovalState" s SET
    "requiredApprovals" = LEAST(s."requiredApprovals", needed),
    approved = (SELECT count(*) FROM "PostApproval" a WHERE a."stateId" = s.id AND a.active) >= LEAST(s."requiredApprovals", needed)
    WHERE s."circleId" = OLD."circleId" AND NOT s.approved;
  RETURN NULL;
END;
$$;

COMMIT;
