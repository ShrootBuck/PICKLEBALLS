BEGIN;

-- CreateTable
CREATE TABLE "Banner" (
    "id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "dismissible" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Banner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Banner_endsAt_startsAt_idx" ON "Banner"("endsAt", "startsAt");

-- Only public banner invalidations use this global scope. PostgreSQL delivers
-- notifications after commit, including writes from another web process.
CREATE FUNCTION pb_banner_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pb_realtime_emit('global', 'banners', 'banners');
  RETURN NULL;
END;
$$;

CREATE TRIGGER pb_banner_change AFTER INSERT OR UPDATE OR DELETE ON "Banner"
FOR EACH STATEMENT EXECUTE FUNCTION pb_banner_change();

COMMIT;
