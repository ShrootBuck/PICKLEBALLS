import { PrismaPg } from "@prisma/adapter-pg";

type Adapter = Awaited<ReturnType<PrismaPg["connect"]>>;
type Transaction = Awaited<ReturnType<Adapter["startTransaction"]>>;

/** Prisma can fan out relation reads, but a pg transaction owns one connection. */
export function serializePrismaTransaction(transaction: Transaction) {
  let pending: Promise<unknown> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>) {
    const result = pending.then(work);
    // A failed statement must not prevent the queued ROLLBACK from running.
    pending = result.catch(() => {});
    return result;
  }

  const queryRaw = transaction.queryRaw.bind(transaction);
  const executeRaw = transaction.executeRaw.bind(transaction);
  const commit = transaction.commit.bind(transaction);
  const rollback = transaction.rollback.bind(transaction);
  transaction.queryRaw = (query) => enqueue(() => queryRaw(query));
  transaction.executeRaw = (query) => enqueue(() => executeRaw(query));
  // These are Prisma's release hooks, not additional SQL COMMIT/ROLLBACKs.
  transaction.commit = () => enqueue(commit);
  transaction.rollback = () => enqueue(rollback);
  // The pg adapter's savepoint methods call this.executeRaw, so they share
  // this queue too. Keep its result conversion and original errors unchanged.
  return transaction;
}

export class SerializedPrismaPg extends PrismaPg {
  override async connect() {
    const adapter = await super.connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) =>
      serializePrismaTransaction(await startTransaction(isolationLevel));
    return adapter;
  }
}
