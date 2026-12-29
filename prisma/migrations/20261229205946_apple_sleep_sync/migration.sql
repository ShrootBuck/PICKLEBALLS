-- CreateTable
CREATE TABLE "SleepSync" (
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "connectionId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "publishing" BOOLEAN NOT NULL DEFAULT false,
    "syncedAt" TIMESTAMP(3),
    "importing" BOOLEAN NOT NULL DEFAULT true,
    "batch" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SleepSync_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "SleepShare" (
    "userId" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,

    CONSTRAINT "SleepShare_pkey" PRIMARY KEY ("userId","circleId")
);

-- CreateTable
CREATE TABLE "SleepSample" (
    "userId" TEXT NOT NULL,
    "sampleId" UUID NOT NULL,
    "start" TIMESTAMPTZ(3) NOT NULL,
    "end" TIMESTAMPTZ(3) NOT NULL,
    "stage" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "importId" TEXT NOT NULL,

    CONSTRAINT "SleepSample_pkey" PRIMARY KEY ("userId","sampleId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SleepSync_sessionId_key" ON "SleepSync"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "SleepSync_connectionId_key" ON "SleepSync"("connectionId");

-- CreateIndex
CREATE UNIQUE INDEX "SleepSync_tokenHash_key" ON "SleepSync"("tokenHash");

-- CreateIndex
CREATE INDEX "SleepShare_circleId_idx" ON "SleepShare"("circleId");

-- CreateIndex
CREATE INDEX "SleepSample_userId_end_idx" ON "SleepSample"("userId", "end");

-- AddForeignKey
ALTER TABLE "SleepSync" ADD CONSTRAINT "SleepSync_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SleepSync" ADD CONSTRAINT "SleepSync_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SleepShare" ADD CONSTRAINT "SleepShare_userId_circleId_fkey" FOREIGN KEY ("userId", "circleId") REFERENCES "Membership"("userId", "circleId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SleepShare" ADD CONSTRAINT "SleepShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "SleepSync"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SleepSample" ADD CONSTRAINT "SleepSample_userId_fkey" FOREIGN KEY ("userId") REFERENCES "SleepSync"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SleepSample" ADD CONSTRAINT "SleepSample_interval"
  CHECK ("start" < "end" AND "stage" IN ('awake','rem','core','deep','asleep','inBed'));

-- A membership can disappear through account/circle removal, outside the
-- sharing endpoint. Erase the source once no audience remains.
CREATE FUNCTION pb_sleep_unshare() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "SleepSync" WHERE "userId" = OLD."userId" FOR UPDATE;
  DELETE FROM "SleepSync" WHERE "userId" = OLD."userId" AND NOT publishing
    AND NOT EXISTS (SELECT FROM "SleepShare" WHERE "userId" = OLD."userId");
  RETURN NULL;
END $$;
CREATE TRIGGER sleep_unshare AFTER DELETE ON "SleepShare"
FOR EACH ROW EXECUTE FUNCTION pb_sleep_unshare();

-- Only a resource invalidation goes out on the websocket.
CREATE TRIGGER realtime_change AFTER INSERT OR DELETE ON "SleepShare"
FOR EACH ROW EXECUTE FUNCTION pb_sleep_change();
