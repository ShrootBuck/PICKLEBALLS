BEGIN;

-- Expand the canonical pair to include (owner, owner). The existing unique
-- index still guarantees one self conversation per account across all circles.
ALTER TABLE "DirectConversation" DROP CONSTRAINT "DirectConversation_scope";
ALTER TABLE "DirectConversation" ADD CONSTRAINT "DirectConversation_scope" CHECK (
  ("circleId" IS NOT NULL AND "userAId" IS NULL AND "userBId" IS NULL) OR
  ("circleId" IS NULL AND "userAId" IS NOT NULL AND "userBId" IS NOT NULL AND "userAId" COLLATE "C" <= "userBId" COLLATE "C")
);

-- Older servers derive the recipient from the other slot. Let those writers
-- send to a self conversation during rollout too. Authorization continues to
-- require conversation membership, and push delivery excludes the sender.
ALTER TABLE "DirectMessage" DROP CONSTRAINT "DirectMessage_different_users";

COMMIT;
