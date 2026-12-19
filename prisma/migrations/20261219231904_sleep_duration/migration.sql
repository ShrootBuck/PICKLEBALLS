-- AlterEnum
ALTER TYPE "AIFeature" ADD VALUE 'SLEEP_EXTRACTION';

-- CreateTable
CREATE TABLE "SleepEntry" (
    "userId" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "wakeDate" DATE NOT NULL,
    "minutes" INTEGER NOT NULL CHECK ("minutes" BETWEEN 1 AND 1440),

    CONSTRAINT "SleepEntry_pkey" PRIMARY KEY ("userId","circleId","wakeDate")
);

-- CreateIndex
CREATE INDEX "SleepEntry_circleId_wakeDate_idx" ON "SleepEntry"("circleId", "wakeDate");

-- AddForeignKey
ALTER TABLE "SleepEntry" ADD CONSTRAINT "SleepEntry_userId_circleId_fkey" FOREIGN KEY ("userId", "circleId") REFERENCES "Membership"("userId", "circleId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Refresh the board without broadcasting the member or their reading.
CREATE FUNCTION pb_sleep_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pb_realtime_invalidate('circle', COALESCE(NEW."circleId", OLD."circleId"), ARRAY['sleep']);
  RETURN NULL;
END $$;

CREATE TRIGGER realtime_change AFTER INSERT OR UPDATE OR DELETE ON "SleepEntry"
FOR EACH ROW EXECUTE FUNCTION pb_sleep_change();
