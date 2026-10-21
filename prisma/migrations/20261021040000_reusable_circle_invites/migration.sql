BEGIN;

-- CreateTable
CREATE TABLE "CircleInviteLink" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "circleId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "joinCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CircleInviteLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CircleInviteLink_tokenHash_key" ON "CircleInviteLink"("tokenHash");

-- CreateIndex
CREATE INDEX "CircleInviteLink_circleId_createdAt_idx" ON "CircleInviteLink"("circleId", "createdAt");

-- AddForeignKey
ALTER TABLE "CircleInviteLink" ADD CONSTRAINT "CircleInviteLink_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep owner controls in other tabs current without broadcasting invite tokens.
CREATE FUNCTION pb_invite_link_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
  PERFORM pb_realtime_invalidate('circle',
    CASE WHEN TG_OP = 'DELETE' THEN OLD."circleId" ELSE NEW."circleId" END,
    ARRAY['circles']);
  RETURN NULL;
END;
$$;
CREATE TRIGGER realtime_change AFTER INSERT OR UPDATE OR DELETE ON "CircleInviteLink"
FOR EACH ROW EXECUTE FUNCTION pb_invite_link_change();

COMMIT;
