BEGIN;

-- CreateTable
CREATE TABLE "PostApprovalState" (
    "id" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "checkInUpdateId" TEXT,
    "streakEventId" TEXT,
    "screenTimeSubmissionId" TEXT,
    "requiredApprovals" INTEGER NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PostApprovalState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostApproval" (
    "id" TEXT NOT NULL,
    "stateId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "revision" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PostApprovalState_checkInUpdateId_key" ON "PostApprovalState"("checkInUpdateId");

-- CreateIndex
CREATE UNIQUE INDEX "PostApprovalState_streakEventId_key" ON "PostApprovalState"("streakEventId");

-- CreateIndex
CREATE UNIQUE INDEX "PostApprovalState_screenTimeSubmissionId_key" ON "PostApprovalState"("screenTimeSubmissionId");

-- CreateIndex
CREATE INDEX "PostApprovalState_circleId_approved_idx" ON "PostApprovalState"("circleId", "approved");

-- CreateIndex
CREATE INDEX "PostApproval_reviewerId_idx" ON "PostApproval"("reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "PostApproval_stateId_reviewerId_revision_key" ON "PostApproval"("stateId", "reviewerId", "revision");

-- AddForeignKey
ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_checkInUpdateId_fkey" FOREIGN KEY ("checkInUpdateId") REFERENCES "CheckInUpdate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_streakEventId_fkey" FOREIGN KEY ("streakEventId") REFERENCES "StreakEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_screenTimeSubmissionId_fkey" FOREIGN KEY ("screenTimeSubmissionId") REFERENCES "ScreenTimeSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostApproval" ADD CONSTRAINT "PostApproval_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "PostApprovalState"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostApproval" ADD CONSTRAINT "PostApproval_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_one_target"
  CHECK (num_nonnulls("checkInUpdateId", "streakEventId", "screenTimeSubmissionId") = 1);
ALTER TABLE "PostApprovalState" ADD CONSTRAINT "PostApprovalState_valid_counts"
  CHECK ("requiredApprovals" >= 0 AND revision >= 0);

-- No synthetic approvals: every existing non-task post begins at zero.
-- Tasks and their earned verdicts are untouched. Solo circles retain the
-- existing zero-peer threshold used by task proofs.
INSERT INTO "PostApprovalState" (id, "circleId", "ownerId", "checkInUpdateId", "requiredApprovals", approved)
SELECT 'CheckInUpdate:' || p.id, p."circleId", p."userId", p.id, peers.needed, peers.needed = 0
FROM "CheckInUpdate" p
CROSS JOIN LATERAL (SELECT (count(*) / 2)::integer AS needed FROM "Membership" m WHERE m."circleId" = p."circleId") peers;

INSERT INTO "PostApprovalState" (id, "circleId", "ownerId", "streakEventId", "requiredApprovals", approved)
SELECT 'StreakEvent:' || p.id, p."circleId", p."userId", p.id, peers.needed, peers.needed = 0
FROM "StreakEvent" p
CROSS JOIN LATERAL (SELECT (count(*) / 2)::integer AS needed FROM "Membership" m WHERE m."circleId" = p."circleId") peers;

INSERT INTO "PostApprovalState" (id, "circleId", "ownerId", "screenTimeSubmissionId", "requiredApprovals", approved)
SELECT 'ScreenTimeSubmission:' || p.id, p."circleId", p."userId", p.id, peers.needed, peers.needed = 0
FROM "ScreenTimeSubmission" p
CROSS JOIN LATERAL (SELECT (count(*) / 2)::integer AS needed FROM "Membership" m WHERE m."circleId" = p."circleId") peers;

-- Covers inserts from both app versions throughout a rolling deploy.
CREATE FUNCTION pb_initialize_post_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needed integer;
BEGIN
  SELECT (count(*) / 2)::integer INTO needed FROM "Membership" WHERE "circleId" = NEW."circleId";
  EXECUTE format('INSERT INTO "PostApprovalState" (id, "circleId", "ownerId", %I, "requiredApprovals", approved) VALUES ($1, $2, $3, $4, $5, $6)', TG_ARGV[0])
    USING TG_TABLE_NAME || ':' || NEW.id, NEW."circleId", NEW."userId", NEW.id, needed, needed = 0;
  RETURN NULL;
END;
$$;
CREATE TRIGGER initialize_post_approvals AFTER INSERT ON "CheckInUpdate"
FOR EACH ROW EXECUTE FUNCTION pb_initialize_post_approvals('checkInUpdateId');
CREATE TRIGGER initialize_post_approvals AFTER INSERT ON "StreakEvent"
FOR EACH ROW EXECUTE FUNCTION pb_initialize_post_approvals('streakEventId');
CREATE TRIGGER initialize_post_approvals AFTER INSERT ON "ScreenTimeSubmission"
FOR EACH ROW EXECUTE FUNCTION pb_initialize_post_approvals('screenTimeSubmissionId');

-- A replacement screenshot cannot inherit votes on different evidence.
-- Keep previous votes for history, but only the current revision counts.
CREATE FUNCTION pb_reset_screen_time_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state_id text; needed integer;
BEGIN
  IF NEW."readingId" IS NOT DISTINCT FROM OLD."readingId" THEN RETURN NULL; END IF;
  SELECT (count(*) / 2)::integer INTO needed FROM "Membership" WHERE "circleId" = NEW."circleId";
  UPDATE "PostApprovalState" SET revision = revision + 1,
    "requiredApprovals" = LEAST("requiredApprovals", needed), approved = LEAST("requiredApprovals", needed) = 0
    WHERE "screenTimeSubmissionId" = NEW.id RETURNING id INTO state_id;
  UPDATE "PostApproval" SET active = false WHERE "stateId" = state_id AND active;
  RETURN NULL;
END;
$$;
CREATE TRIGGER reset_screen_time_approvals AFTER UPDATE OF "readingId" ON "ScreenTimeSubmission"
FOR EACH ROW EXECUTE FUNCTION pb_reset_screen_time_approvals();

-- Membership shrinkage lowers pending targets, never revokes earned votes,
-- never raises targets on growth, and works for older membership writers too.
CREATE FUNCTION pb_lower_post_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needed integer;
BEGIN
  SELECT (count(*) / 2)::integer INTO needed FROM "Membership" WHERE "circleId" = OLD."circleId";
  UPDATE "PostApprovalState" s SET
    "requiredApprovals" = LEAST(s."requiredApprovals", needed),
    approved = (SELECT count(*) FROM "PostApproval" a WHERE a."stateId" = s.id AND a.active) >= LEAST(s."requiredApprovals", needed)
    WHERE s."circleId" = OLD."circleId" AND NOT s.approved;
  RETURN NULL;
END;
$$;
CREATE TRIGGER lower_post_approvals AFTER DELETE OR UPDATE OF "circleId" ON "Membership"
FOR EACH ROW EXECUTE FUNCTION pb_lower_post_approvals();

CREATE TRIGGER realtime_change AFTER INSERT OR UPDATE OR DELETE ON "PostApprovalState"
FOR EACH ROW EXECUTE FUNCTION pb_realtime_change('circle', 'circleId');

COMMIT;
