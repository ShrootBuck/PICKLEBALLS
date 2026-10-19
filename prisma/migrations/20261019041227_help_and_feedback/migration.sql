-- CreateEnum
CREATE TYPE "SupportCategory" AS ENUM ('BUG', 'FEEDBACK', 'QUESTION');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterTable
ALTER TABLE "NotificationPreference" ADD COLUMN     "supportReplies" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "SupportThread" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "category" "SupportCategory" NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "needsReply" BOOLEAN NOT NULL DEFAULT true,
    "userUnread" BOOLEAN NOT NULL DEFAULT false,
    "adminUnread" BOOLEAN NOT NULL DEFAULT true,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "context" JSONB,
    "release" VARCHAR(100),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT,
    "clientId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "body" VARCHAR(8000) NOT NULL,
    "staff" BOOLEAN NOT NULL DEFAULT false,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAttachment" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "messageId" TEXT,
    "objectKey" TEXT NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportPushDelivery" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportPushDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportThread_userId_lastMessageAt_id_idx" ON "SupportThread"("userId", "lastMessageAt", "id");

-- CreateIndex
CREATE INDEX "SupportThread_status_needsReply_lastMessageAt_id_idx" ON "SupportThread"("status", "needsReply", "lastMessageAt", "id");

-- CreateIndex
CREATE INDEX "SupportThread_userId_userUnread_idx" ON "SupportThread"("userId", "userUnread");

-- CreateIndex
CREATE INDEX "SupportThread_adminUnread_idx" ON "SupportThread"("adminUnread");

-- CreateIndex
CREATE UNIQUE INDEX "SupportThread_userId_clientId_key" ON "SupportThread"("userId", "clientId");

-- CreateIndex
CREATE INDEX "SupportMessage_authorId_idx" ON "SupportMessage"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_threadId_sequence_key" ON "SupportMessage"("threadId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_threadId_authorId_clientId_key" ON "SupportMessage"("threadId", "authorId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportAttachment_objectKey_key" ON "SupportAttachment"("objectKey");

-- CreateIndex
CREATE INDEX "SupportAttachment_ownerId_idx" ON "SupportAttachment"("ownerId");

-- CreateIndex
CREATE INDEX "SupportAttachment_messageId_createdAt_idx" ON "SupportAttachment"("messageId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportPushDelivery_completedAt_nextAttemptAt_idx" ON "SupportPushDelivery"("completedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "SupportPushDelivery_recipientId_idx" ON "SupportPushDelivery"("recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportPushDelivery_messageId_recipientId_key" ON "SupportPushDelivery"("messageId", "recipientId");

-- AddForeignKey
ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "SupportThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAttachment" ADD CONSTRAINT "SupportAttachment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAttachment" ADD CONSTRAINT "SupportAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "SupportMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportPushDelivery" ADD CONSTRAINT "SupportPushDelivery_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "SupportMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportPushDelivery" ADD CONSTRAINT "SupportPushDelivery_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
