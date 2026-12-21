const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Store = require("../models/superadmin/Store");
const PainterProfile = require("../models/painter/PainterProfile");
const StoreSparkClubTask = require("../models/painter/StoreSparkClubTask");
const { getStoreSparkClubTasks } = require("../controllers/superadmin/painterCRMController");

test("Store Manager Spark Club tasks query painter profiles using assigned Store IDs", async (t) => {
  const storeId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const assignedStore = { _id: storeId, storeCode: "STR-001", storeName: "Assigned Store" };
  const storeQueries = [];

  t.mock.method(Store, "find", (filter) => {
    storeQueries.push(filter);
    return {
      select() { return this; },
      lean: async () => [assignedStore],
    };
  });
  t.mock.method(StoreSparkClubTask, "find", () => ({
    populate() { return this; },
    sort() { return this; },
    lean: async () => [],
  }));
  t.mock.method(PainterProfile, "find", () => ({
    select() { return this; },
    lean: async () => [],
  }));

  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getStoreSparkClubTasks({
    query: {},
    storeUser: { _id: managerId, role: "STORE_MANAGER", assignedStoreIds: [storeId] },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(storeQueries[1]._id, { $in: [String(storeId)] });
  assert.deepEqual(res.body.tasks, []);
});
