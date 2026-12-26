const test = require("node:test");
const assert = require("node:assert/strict");
const removeLegacyTokenRedemptionIndex = require("../utils/removeLegacyTokenRedemptionIndex");

test("drops only the unique masterTransactionId index", async () => {
  const droppedIndexes = [];
  const collection = {
    listIndexes: () => ({
      toArray: async () => [
        { name: "_id_", key: { _id: 1 }, unique: true },
        { name: "masterTransactionId_1", key: { masterTransactionId: 1 }, unique: true },
        { name: "scannedAt_-1", key: { scannedAt: -1 } },
      ],
    }),
    dropIndex: async (name) => droppedIndexes.push(name),
  };

  const removedIndex = await removeLegacyTokenRedemptionIndex(collection);

  assert.equal(removedIndex, "masterTransactionId_1");
  assert.deepEqual(droppedIndexes, ["masterTransactionId_1"]);
});

test("leaves non-unique or compound masterTransactionId indexes untouched", async () => {
  const droppedIndexes = [];
  const collection = {
    listIndexes: () => ({
      toArray: async () => [
        { name: "masterTransactionId_1", key: { masterTransactionId: 1 } },
        {
          name: "masterTransactionId_1_tokenId_1",
          key: { masterTransactionId: 1, tokenId: 1 },
          unique: true,
        },
      ],
    }),
    dropIndex: async (name) => droppedIndexes.push(name),
  };

  const removedIndex = await removeLegacyTokenRedemptionIndex(collection);

  assert.equal(removedIndex, null);
  assert.deepEqual(droppedIndexes, []);
});
