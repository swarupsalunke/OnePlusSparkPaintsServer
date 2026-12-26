const removeLegacyTokenRedemptionIndex = async (collection) => {
  const indexes = await collection.listIndexes().toArray();
  const legacyIndex = indexes.find((index) => {
    const keys = Object.entries(index.key || {});
    return index.unique === true &&
      keys.length === 1 &&
      keys[0][0] === "masterTransactionId" &&
      keys[0][1] === 1;
  });

  if (!legacyIndex) return null;

  await collection.dropIndex(legacyIndex.name);
  return legacyIndex.name;
};

module.exports = removeLegacyTokenRedemptionIndex;
