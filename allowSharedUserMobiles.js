const mongoose = require("mongoose");

const isMobileIndex = (index) =>
  Object.keys(index.key || {}).length === 1 &&
  (index.key.mobile === 1 || index.key.mobile === -1);

const migrateMobileIndexes = async (collection, apply) => {
  const indexes = await collection.indexes();
  const uniqueIndexes = indexes.filter((index) => isMobileIndex(index) && index.unique);
  const hasLookupIndex = indexes.some((index) => isMobileIndex(index) && !index.unique);
  if (apply) {
    for (const index of uniqueIndexes) {
      await collection.dropIndex(index.name);
    }
    if (!hasLookupIndex) {
      await collection.createIndex({ mobile: 1 }, { name: "mobile_lookup" });
    }
  }
  return { uniqueIndexes: uniqueIndexes.map((index) => index.name), hasLookupIndex };
};

if (require.main === module) {
  require("dotenv").config();
  const apply = process.argv.includes("--apply");
  const run = async () => {
    if (!process.env.MONGO_URI) {
      throw new Error("Set MONGO_URI explicitly for the database to migrate.");
    }
    const databaseOption = process.argv.indexOf("--database");
    const expectedDatabase = databaseOption >= 0 ? process.argv[databaseOption + 1] : "";
    if (apply && (!expectedDatabase || expectedDatabase.startsWith("--"))) {
      throw new Error("Pass --database <database-name> with --apply.");
    }
    await mongoose.connect(process.env.MONGO_URI);
    try {
      if (apply && mongoose.connection.name !== expectedDatabase) {
        throw new Error("Connected database does not match --database; no indexes were changed.");
      }
      const collection = mongoose.connection.collection("users");
      const result = await migrateMobileIndexes(collection, apply);
      console.log(`Database: ${mongoose.connection.name}; collection: users`);
      console.log(`Unique mobile indexes: ${result.uniqueIndexes.join(", ") || "none"}`);
      console.log(apply
        ? "Migration applied. A non-unique mobile lookup index is available."
        : "Dry run only. Re-run with --apply --database <database-name> after verification.");
    } finally {
      await mongoose.disconnect();
    }
  };
  run().catch((error) => {
    console.error("Shared-mobile migration failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrateMobileIndexes };
