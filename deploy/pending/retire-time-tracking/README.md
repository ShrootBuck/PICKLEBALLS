# Second release: delete retired tracking storage

This directory is deliberately outside `prisma/migrations`. The first release
removes the application features, sets compatibility generation 2, and supplies
legacy proof-column defaults so older workers can finish newly queued uploads.
The ignored Prisma definitions are temporary deployment compatibility only.

After that release has been deployed:

1. Run `bun scripts/verify-production-deploy.ts --watch` and confirm both web and
   worker report the preparation commit. Any legacy Trigger.dev media workers
   must also be updated or drained before deleting proof columns; the database
   generation lock covers the self-hosted web and worker, not Trigger.dev.
2. Create a new timestamped `prisma/migrations/<timestamp>_remove_time_tracking`
   directory. Move this directory's `migration.sql` and `deployment.json` there.
   Keep `deploy/compatibility.json` at generation 2. This can accompany the next
   unrelated feature release. Reconcile the staged `pb_realtime_change` function
   with any newer realtime migrations before activating it, so later features
   keep their invalidations.
3. Remove the ignored `WorkSession`, `TimeblockChat`, and
   `TimeblockChatAttachment` models from `prisma/schema.prisma`, the ignored
   `workSessions`, `timeblockChat`, and `timeblockRoutine` relations/field, and
   the ignored `startedAt`/`completedAt` columns on `TaskProof` and `PendingProof`.
   Remove the TaskProof index on `[ownerId, completedAt]` as well.
4. Point `tests/retire-time-tracking.migration.ts` at the activated cleanup SQL,
   update the SQL path in `tests/zz-retired-tracking.integration.ts` and have
   that test verify the already-migrated shape instead of applying cleanup again,
   and exclude that final migration from its initial setup replay (the test
   deliberately populates the retired tables before applying cleanup).
   Remove this staging directory once activated. Regenerate Prisma, run the
   migration and integration suites, typecheck, and build before committing.
5. Push the second release and verify both services again. The migration runner
   refuses cleanup while a generation 1 process holds its database lock.

The transaction queues exact attachment keys and a dedicated storage-prefix
sweep before dropping tables. Cleanup retries through the existing ObjectDeletion
worker for late signed uploads. It retains tasks, proof, reviews, media, pending
uploads, submission timestamps, streaks, messages, and all unrelated records.
Existing database migrations are immutable and are intentionally left intact.
