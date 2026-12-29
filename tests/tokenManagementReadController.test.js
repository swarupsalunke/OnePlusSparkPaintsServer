const test = require("node:test");
const assert = require("node:assert/strict");
const GeneratedToken = require("../models/superadmin/GeneratedToken");
const TokenPointConfiguration = require("../models/superadmin/TokenPointConfiguration");
const TokenRedemption = require("../models/superadmin/TokenRedemption");
const User = require("../models/superadmin/User");
const {
  getConfigurations,
  getTokenSummary,
  getTokens,
  getTokenTransactions,
  setConfigurationStatus,
} = require("../controllers/superadmin/tokenManagementController");

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("configuration read returns persisted configurations in sorted order", async () => {
  const originalFind = TokenPointConfiguration.find;
  const configurations = [{ _id: "config-1" }];
  try {
    TokenPointConfiguration.find = () => ({
      sort: (sort) => {
        assert.deepEqual(sort, { productName: 1, bucketSize: 1 });
        return { lean: async () => configurations };
      },
    });

    const res = response();
    await getConfigurations({}, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.configurations, configurations);
  } finally {
    TokenPointConfiguration.find = originalFind;
  }
});

test("configuration status endpoint persists the requested active state", async () => {
  const originalUpdate = TokenPointConfiguration.findByIdAndUpdate;
  try {
    TokenPointConfiguration.findByIdAndUpdate = async (id, update, options) => {
      assert.equal(id, "507f1f77bcf86cd799439061");
      assert.deepEqual(update, { $set: { isActive: false } });
      assert.deepEqual(options, { new: true });
      return { _id: id, isActive: false };
    };

    const res = response();
    await setConfigurationStatus({
      params: { id: "507f1f77bcf86cd799439061" },
      body: { isActive: false },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.configuration.isActive, false);
  } finally {
    TokenPointConfiguration.findByIdAndUpdate = originalUpdate;
  }
});

test("summary combines token status counts with completed redemption totals", async () => {
  const originals = {
    updateMany: GeneratedToken.updateMany,
    tokenAggregate: GeneratedToken.aggregate,
    redemptionAggregate: TokenRedemption.aggregate,
  };
  try {
    GeneratedToken.updateMany = async (filter, update) => {
      assert.equal(filter.status, "Not Used");
      assert.deepEqual(update, { $set: { status: "Expired" } });
    };
    GeneratedToken.aggregate = async () => [{
      totalGenerated: 12,
      usedTokens: 4,
      unusedTokens: 5,
      expiredTokens: 2,
    }];
    TokenRedemption.aggregate = async () => [{
      painterPointsDistributed: 480,
      dealerPointsDistributed: 160,
      painterCashbackDistributed: 48.5,
      dealerCashbackDistributed: 16.25,
    }];

    const res = response();
    await getTokenSummary({}, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.summary, {
      totalGenerated: 12,
      usedTokens: 4,
      unusedTokens: 5,
      expiredTokens: 2,
      painterPointsDistributed: 480,
      dealerPointsDistributed: 160,
      painterCashbackDistributed: 48.5,
      dealerCashbackDistributed: 16.25,
    });
  } finally {
    GeneratedToken.updateMany = originals.updateMany;
    GeneratedToken.aggregate = originals.tokenAggregate;
    TokenRedemption.aggregate = originals.redemptionAggregate;
  }
});

test("token list applies filters and pagination to the same query", async () => {
  const originals = {
    updateMany: GeneratedToken.updateMany,
    find: GeneratedToken.find,
    countDocuments: GeneratedToken.countDocuments,
  };
  const productId = "507f1f77bcf86cd799439062";
  const tokens = [{ tokenId: "OS-TK-SEARCH" }];
  let observedFilter;
  let observedSkip;
  let observedLimit;
  try {
    GeneratedToken.updateMany = async () => {};
    GeneratedToken.find = (filter) => {
      observedFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        skip(value) { observedSkip = value; return this; },
        limit(value) { observedLimit = value; return this; },
        lean: async () => tokens,
      };
    };
    GeneratedToken.countDocuments = async (filter) => {
      assert.equal(filter, observedFilter);
      return 21;
    };

    const res = response();
    await getTokens({
      query: {
        search: "OS-TK-SEARCH",
        product: productId,
        bucketSize: "4 LTR Pail",
        status: "Not Used",
        from: "2026-01-01",
        to: "2026-01-02",
        page: "2",
        limit: "10",
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(observedFilter.product, productId);
    assert.equal(observedFilter.bucketSize, "4 LTR Pail");
    assert.equal(observedFilter.status, "Not Used");
    assert.equal(observedFilter.createdAt.$gte.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(observedFilter.createdAt.$lte.toISOString(), "2026-01-02T23:59:59.999Z");
    assert.equal(observedFilter.$or[0].tokenId.test("OS-TK-SEARCH"), true);
    assert.equal(observedSkip, 10);
    assert.equal(observedLimit, 10);
    assert.deepEqual(res.body.tokens, tokens);
    assert.deepEqual(res.body.pagination, { page: 2, limit: 10, total: 21, pages: 3 });
  } finally {
    GeneratedToken.updateMany = originals.updateMany;
    GeneratedToken.find = originals.find;
    GeneratedToken.countDocuments = originals.countDocuments;
  }
});

test("token list rejects malformed product filters instead of returning unfiltered data", async () => {
  const originalUpdate = GeneratedToken.updateMany;
  try {
    GeneratedToken.updateMany = async () => {
      assert.fail("Invalid filters must be rejected before database access");
    };
    const res = response();
    await getTokens({ query: { product: "not-an-object-id" } }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /product filter/);
  } finally {
    GeneratedToken.updateMany = originalUpdate;
  }
});

test("transaction history applies filters and returns paginated redemptions", async () => {
  const originals = {
    find: TokenRedemption.find,
    countDocuments: TokenRedemption.countDocuments,
  };
  const transactions = [{ tokenId: "OS-TK-USED" }];
  let observedFilter;
  let observedSkip;
  let observedLimit;
  try {
    TokenRedemption.find = (filter) => {
      observedFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        skip(value) { observedSkip = value; return this; },
        limit(value) { observedLimit = value; return this; },
        lean: async () => transactions,
      };
    };
    TokenRedemption.countDocuments = async (filter) => {
      assert.equal(filter, observedFilter);
      return 1;
    };

    const res = response();
    await getTokenTransactions({
      query: {
        search: "OS-TK-USED",
        bucketSize: "20 LTR",
        from: "2026-02-01",
        page: "1",
        limit: "5",
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(observedFilter.bucketSize, "20 LTR");
    assert.equal(observedFilter.scannedAt.$gte.toISOString(), "2026-02-01T00:00:00.000Z");
    assert.equal(observedFilter.$or[0].tokenId.test("OS-TK-USED"), true);
    assert.equal(observedSkip, 0);
    assert.equal(observedLimit, 5);
    assert.deepEqual(res.body.transactions, transactions);
    assert.deepEqual(res.body.pagination, { page: 1, limit: 5, total: 1, pages: 1 });
  } finally {
    TokenRedemption.find = originals.find;
    TokenRedemption.countDocuments = originals.countDocuments;
  }
});

test("transaction history search matches painter and dealer user IDs", async () => {
  const originals = {
    find: TokenRedemption.find,
    countDocuments: TokenRedemption.countDocuments,
  };
  const userId = "507f1f77bcf86cd799439099";
  let observedFilter;
  try {
    TokenRedemption.find = (filter) => {
      observedFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        lean: async () => [],
      };
    };
    TokenRedemption.countDocuments = async () => 0;

    const res = response();
    await getTokenTransactions({ query: { search: userId } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(observedFilter.$or.length, 8);
    assert.equal(observedFilter.$or[6].painter.toString(), userId);
    assert.equal(observedFilter.$or[7].dealer.toString(), userId);
  } finally {
    TokenRedemption.find = originals.find;
    TokenRedemption.countDocuments = originals.countDocuments;
  }
});

test("transaction history search resolves generated User IDs to painter and dealer references", async () => {
  const originals = {
    userFind: User.find,
    redemptionFind: TokenRedemption.find,
    countDocuments: TokenRedemption.countDocuments,
  };
  const painterObjectId = "507f1f77bcf86cd799439091";
  const dealerObjectId = "507f1f77bcf86cd799439092";
  let observedUserFilter;
  let observedFilter;
  try {
    User.find = (filter) => {
      observedUserFilter = filter;
      return {
        select() { return this; },
        lean: async () => [{ _id: painterObjectId }, { _id: dealerObjectId }],
      };
    };
    TokenRedemption.find = (filter) => {
      observedFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        lean: async () => [],
      };
    };
    TokenRedemption.countDocuments = async () => 0;

    const res = response();
    await getTokenTransactions({ query: { search: "USR123" } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(observedUserFilter.userId.test("USR123"), true);
    assert.deepEqual(observedUserFilter.role, { $in: ["PAINTER", "DEALER"] });
    assert.deepEqual(observedFilter.$or[6], { painter: { $in: [painterObjectId, dealerObjectId] } });
    assert.deepEqual(observedFilter.$or[7], { dealer: { $in: [painterObjectId, dealerObjectId] } });
  } finally {
    User.find = originals.userFind;
    TokenRedemption.find = originals.redemptionFind;
    TokenRedemption.countDocuments = originals.countDocuments;
  }
});
