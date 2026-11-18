-- CreateTable
CREATE TABLE "NativePushDevice" (
    "installationHash" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NativePushDevice_pkey" PRIMARY KEY ("installationHash")
);

-- CreateTable
CREATE TABLE "NativePushReceipt" (
    "ticketId" TEXT NOT NULL,
    "installationHash" TEXT NOT NULL,
    "registeredAt" TIMESTAMP(3) NOT NULL,
    "checkAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NativePushReceipt_pkey" PRIMARY KEY ("ticketId")
);

-- CreateIndex
CREATE UNIQUE INDEX "NativePushDevice_token_key" ON "NativePushDevice"("token");

-- CreateIndex
CREATE INDEX "NativePushDevice_sessionId_idx" ON "NativePushDevice"("sessionId");

-- CreateIndex
CREATE INDEX "NativePushReceipt_checkAfter_idx" ON "NativePushReceipt"("checkAfter");

-- AddForeignKey
ALTER TABLE "NativePushDevice" ADD CONSTRAINT "NativePushDevice_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativePushReceipt" ADD CONSTRAINT "NativePushReceipt_installationHash_fkey" FOREIGN KEY ("installationHash") REFERENCES "NativePushDevice"("installationHash") ON DELETE CASCADE ON UPDATE CASCADE;
