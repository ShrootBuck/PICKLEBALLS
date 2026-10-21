-- CreateTable
CREATE TABLE "MessagePoll" (
    "messageId" TEXT NOT NULL,
    "question" VARCHAR(280) NOT NULL,
    "multiple" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "MessagePoll_pkey" PRIMARY KEY ("messageId")
);

-- CreateTable
CREATE TABLE "MessagePollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" VARCHAR(100) NOT NULL,

    CONSTRAINT "MessagePollOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessagePollVote" (
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "MessagePollVote_pkey" PRIMARY KEY ("optionId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessagePollOption_pollId_position_key" ON "MessagePollOption"("pollId", "position");

-- CreateIndex
CREATE INDEX "MessagePollVote_userId_idx" ON "MessagePollVote"("userId");

-- AddForeignKey
ALTER TABLE "MessagePoll" ADD CONSTRAINT "MessagePoll_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DirectMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessagePollOption" ADD CONSTRAINT "MessagePollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "MessagePoll"("messageId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessagePollVote" ADD CONSTRAINT "MessagePollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "MessagePollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessagePollVote" ADD CONSTRAINT "MessagePollVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
