BEGIN;

-- Compatibility defaults let older workers finish newly queued proof during rollout.
-- These ignored columns are removed by the separately staged contract migration.
-- AlterTable
ALTER TABLE "PendingProof" ALTER COLUMN "startedAt" SET DEFAULT (CURRENT_TIMESTAMP - '00:00:00.001'::interval),
ALTER COLUMN "completedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "TaskProof" ALTER COLUMN "completedAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "startedAt" SET DEFAULT (CURRENT_TIMESTAMP - '00:00:00.001'::interval);


-- Preserve account-deletion cleanup while the retired tables await contract.
CREATE FUNCTION pb_retired_chat_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "ObjectDeletion" (key, "retryUntil")
  SELECT "objectKey", now() + interval '3 days' FROM "TimeblockChatAttachment" WHERE "chatId" = OLD.id
  ON CONFLICT (key) DO UPDATE SET "nextAttemptAt" = now(), "retryUntil" = now() + interval '3 days';
  INSERT INTO "ObjectDeletion" (key, prefix, "retryUntil")
  VALUES ('timeblock-chat/' || OLD.id || '/', true, now() + interval '3 days')
  ON CONFLICT (key) DO UPDATE SET prefix = true, "nextAttemptAt" = now(), "retryUntil" = now() + interval '3 days';
  RETURN OLD;
END;
$$;
CREATE TRIGGER retired_chat_cleanup BEFORE DELETE ON "TimeblockChat"
FOR EACH ROW EXECUTE FUNCTION pb_retired_chat_cleanup();

COMMIT;
