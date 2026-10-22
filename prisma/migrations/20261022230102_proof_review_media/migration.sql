-- AlterTable
ALTER TABLE "TaskProofReview" ADD COLUMN     "mediaIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
