const mongoose = require('mongoose');

/**
 * Checks whether the current MongoDB topology supports multi-document transactions
 * (replica set or mongos). Returns false for standalone MongoDB instances.
 */
const supportsTransactions = () => {
  const topologyType = mongoose.connection?.client?.topology?.description?.type;
  return (
    topologyType === 'ReplicaSetWithPrimary' ||
    topologyType === 'Sharded' ||
    topologyType === 'LoadBalanced'
  );
};

/**
 * Runs an async operation inside a MongoDB transaction when supported,
 * otherwise runs without a session so callers can execute compensating rollback logic.
 */
const runWithOptionalTransaction = async (work) => {
  if (!supportsTransactions()) {
    return work(null, false);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session, true);
    });
    return result;
  } catch (err) {
    // Fallback cleanly if server rejects transactions at runtime (code 20: IllegalOperation)
    if (err?.code === 20 || /Transaction numbers are only allowed/i.test(err?.message || '')) {
      return work(null, false);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

module.exports = { runWithOptionalTransaction, supportsTransactions };
