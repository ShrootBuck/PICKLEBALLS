BEGIN;

-- AlterTable
ALTER TABLE "Commitment" ADD COLUMN     "recurringTaskId" TEXT;

-- CreateTable
CREATE TABLE "RecurringTask" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "weekdays" INTEGER[],
    "scheduledThrough" DATE NOT NULL,
    "pausedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecurringTask_circleId_scheduledThrough_idx" ON "RecurringTask"("circleId", "scheduledThrough");

-- CreateIndex
CREATE INDEX "RecurringTask_userId_circleId_idx" ON "RecurringTask"("userId", "circleId");

-- CreateIndex
-- Existing tasks have no repeat, and NULLs never collide.
CREATE UNIQUE INDEX "Commitment_recurringTaskId_day_key" ON "Commitment"("recurringTaskId", "day");

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_recurringTaskId_fkey" FOREIGN KEY ("recurringTaskId") REFERENCES "RecurringTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only the owner manages a repeat. Each day's Commitment already refreshes the circle.
CREATE TRIGGER realtime_change AFTER INSERT OR UPDATE OR DELETE ON "RecurringTask"
FOR EACH ROW EXECUTE FUNCTION pb_realtime_change('user', 'userId');

COMMIT;
