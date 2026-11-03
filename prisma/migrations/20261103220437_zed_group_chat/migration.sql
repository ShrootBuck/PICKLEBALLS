BEGIN;

-- CreateEnum
CREATE TYPE "ZedReplyStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AIFeature" ADD VALUE 'GROUP_CHAT';

-- CreateTable
CREATE TABLE "ZedReply" (
    "messageId" TEXT NOT NULL,
    "status" "ZedReplyStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ZedReply_pkey" PRIMARY KEY ("messageId")
);

-- CreateIndex
CREATE INDEX "ZedReply_status_nextAttemptAt_idx" ON "ZedReply"("status", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "ZedReply" ADD CONSTRAINT "ZedReply_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DirectMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
