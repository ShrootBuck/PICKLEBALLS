-- CreateTable
CREATE TABLE "BannerPushDelivery" (
    "id" TEXT NOT NULL,
    "bannerId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BannerPushDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BannerPushDelivery_completedAt_nextAttemptAt_idx" ON "BannerPushDelivery"("completedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "BannerPushDelivery_recipientId_idx" ON "BannerPushDelivery"("recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "BannerPushDelivery_bannerId_recipientId_key" ON "BannerPushDelivery"("bannerId", "recipientId");

-- AddForeignKey
ALTER TABLE "BannerPushDelivery" ADD CONSTRAINT "BannerPushDelivery_bannerId_fkey" FOREIGN KEY ("bannerId") REFERENCES "Banner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BannerPushDelivery" ADD CONSTRAINT "BannerPushDelivery_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
