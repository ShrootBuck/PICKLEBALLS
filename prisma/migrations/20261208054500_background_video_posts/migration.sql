CREATE TABLE "PendingMediaPost" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "mediaIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PendingMediaPost_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PendingMediaPost_ownerId_circleId_dismissed_idx" ON "PendingMediaPost"("ownerId", "circleId", "dismissed");
CREATE INDEX "PendingMediaPost_circleId_idx" ON "PendingMediaPost"("circleId");

ALTER TABLE "PendingMediaPost" ADD CONSTRAINT "PendingMediaPost_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PendingMediaPost" ADD CONSTRAINT "PendingMediaPost_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER realtime_change AFTER INSERT OR UPDATE OR DELETE ON "PendingMediaPost" FOR EACH ROW EXECUTE FUNCTION pb_realtime_change('user', 'ownerId', 'media');
