-- CreateTable
CREATE TABLE "ClientRelease" (
    "sessionId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "version" TEXT,
    "build" TEXT,
    "channel" TEXT,
    "updateId" TEXT,
    "runtime" TEXT,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientRelease_pkey" PRIMARY KEY ("sessionId","platform")
);

-- AddForeignKey
ALTER TABLE "ClientRelease" ADD CONSTRAINT "ClientRelease_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
