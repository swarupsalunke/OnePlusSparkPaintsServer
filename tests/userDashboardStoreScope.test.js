const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/superadmin/User");
const Store = require("../models/superadmin/Store");
const Order = require("../models/superadmin/Order");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const { getUserStats } = require("../controllers/superadmin/userController");

const STORE_ID = "507f1f77bcf86cd799439011";

test("store manager dashboard stats only aggregate assigned-store orders", async () => {
  const originals = {
    storeFind: Store.find,
    userCountDocuments: User.countDocuments,
    orderCountDocuments: Order.countDocuments,
    orderDistinct: Order.distinct,
    orderAggregate: Order.aggregate,
    orderFind: Order.find,
    rewardCountDocuments: RewardTransaction.countDocuments,
  };
  const aggregateCalls = [];
  let orderCountFilter;
  let activityFilter;

  Store.find = () => ({
    select() {
      return this;
    },
    async lean() {
      return [{ _id: STORE_ID }];
    },
  });
  User.countDocuments = async () => {
    throw new Error("Store manager dashboard must not count global users");
  };
  Order.countDocuments = async (filter) => {
    orderCountFilter = filter;
    return 3;
  };
  Order.distinct = async () => ["dealer-1"];
  Order.aggregate = async (pipeline) => {
    aggregateCalls.push(pipeline);
    return pipeline.some((stage) => stage.$group?._id === null)
      ? [{ _id: null, total: 125, unpricedOrders: 1 }]
      : [];
  };
  Order.find = (filter) => {
    activityFilter = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return this;
      },
      async lean() {
        return [];
      },
    };
  };
  RewardTransaction.countDocuments = async () => {
    throw new Error("Store manager dashboard must not count global rewards");
  };

  try {
    const response = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    await getUserStats(
      {
        storeUser: { _id: "manager-1", role: "STORE_MANAGER" },
        query: { fromDate: "2026-12-01", toDate: "2026-12-07" },
      },
      response
    );

    const expectedStoreFilter = { $in: [STORE_ID] };
    assert.equal(response.statusCode, 200);
    assert.deepEqual(orderCountFilter.storeId, expectedStoreFilter);
    assert.deepEqual(activityFilter.storeId, expectedStoreFilter);
    assert.equal(aggregateCalls.length, 5);
    for (const pipeline of aggregateCalls) {
      const match = pipeline.find((stage) => stage.$match);
      assert.deepEqual(match.$match.storeId, expectedStoreFilter);
    }
    assert.equal(response.body.stats.totalOrders, 3);
    assert.equal(response.body.stats.totalSales, 125);
    assert.equal(response.body.stats.totalUsers, null);
    assert.equal(response.body.stats.totalRewards, null);
    assert.equal(response.body.stats.kyc.pending, null);
  } finally {
    Store.find = originals.storeFind;
    User.countDocuments = originals.userCountDocuments;
    Order.countDocuments = originals.orderCountDocuments;
    Order.distinct = originals.orderDistinct;
    Order.aggregate = originals.orderAggregate;
    Order.find = originals.orderFind;
    RewardTransaction.countDocuments = originals.rewardCountDocuments;
  }
});
