-- AlterTable
ALTER TABLE "Circle" ADD COLUMN     "timeZone" VARCHAR(100) NOT NULL DEFAULT 'America/Phoenix';

-- AlterTable
ALTER TABLE "Streak" ADD COLUMN     "retiredTimeZone" VARCHAR(100),
ADD COLUMN     "startedDay" DATE;

-- Preserve historical calendar days and retired summaries. Prisma timestamps
-- are UTC instants stored without a timezone, so attach UTC before conversion.
UPDATE "Streak"
SET "startedDay" = ("startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Phoenix')::date,
    "retiredTimeZone" = CASE WHEN "retiredAt" IS NOT NULL THEN 'America/Phoenix' END;
