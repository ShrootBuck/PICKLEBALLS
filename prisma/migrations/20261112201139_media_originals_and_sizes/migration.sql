BEGIN;

-- AlterTable
-- Additive only. Existing uploads keep NULL sizes and no smaller copies until
-- the worker fills them in; their originals were already discarded.
ALTER TABLE "MediaUpload" ADD COLUMN     "height" INTEGER,
ADD COLUMN     "originalKey" TEXT,
ADD COLUMN     "variantAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "variants" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "variantsAt" TIMESTAMP(3),
ADD COLUMN     "width" INTEGER;

COMMIT;
