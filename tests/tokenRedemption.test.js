const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const GeneratedToken = require("../models/superadmin/GeneratedToken");
const PainterProfile = require("../models/painter/PainterProfile");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const RewardWallet = require("../models/superadmin/RewardWallet");
const TokenRedemption = require("../models/superadmin/TokenRedemption");
const User = require("../models/superadmin/User");
const { redeemToken } = require("../controllers/painter/tokenRedemptionController");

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

test("one authenticated painter scan credits both linked wallets and records transactions", async () => {
  const ids = {
    painter: "507f1f77bcf86cd799439011",
    dealer: "507f1f77bcf86cd799439012",
    product: "507f1f77bcf86cd799439013",
    token: "507f1f77bcf86cd799439014",
  };
  const originals = {
    startSession: mongoose.startSession,
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
    tokenFindOneAndUpdate: GeneratedToken.findOneAndUpdate,
    profileFindOne: PainterProfile.findOne,
    walletUpdate: RewardWallet.findOneAndUpdate,
    transactionsInsert: RewardTransaction.insertMany,
    redemptionCreate: TokenRedemption.create,
  };
  const walletCredits = [];
  let insertedTransactions = [];
  let redemptionDocument;
  let transactionSession;
  const token = {
    _id: ids.token,
    tokenId: "OS-TK-EXAMPLE",
    product: ids.product,
    productName: "Classic Interior Emulsion",
    bucketSize: "20 LTR",
    painterPoints: 120,
    dealerPoints: 40,
    tokenCash: 20,
    painterCashback: 15,
    dealerCashback: 5,
    status: "Not Used",
    expiresAt: new Date(Date.now() + 60_000),
    scannedAt: new Date(),
  };
  try {
    mongoose.startSession = async () => ({
      async withTransaction(callback) {
        transactionSession = this;
        await callback();
      },
      async endSession() {},
    });
    User.findOne = (filter) => ({
      select: async () => filter.role === "PAINTER"
        ? { _id: ids.painter, name: "Painter", mobile: "1111111111", status: "ACTIVE" }
        : { _id: ids.dealer, name: "Dealer", mobile: "2222222222", status: "ACTIVE" },
    });
    GeneratedToken.findOne = async () => token;
    GeneratedToken.findOneAndUpdate = async (filter, update, options) => {
      assert.equal(filter.status, "Not Used");
      assert.equal(options.session, transactionSession);
      return { ...token, ...update.$set };
    };
    PainterProfile.findOne = () => ({
      select: () => ({
        lean: async () => ({
          registrationSource: { type: "DEALER", referenceId: ids.dealer },
        }),
      }),
    });
    RewardWallet.findOneAndUpdate = async (filter, update, options) => {
      walletCredits.push({ filter, update, options });
      return {};
    };
    RewardTransaction.insertMany = async (records, options) => {
      insertedTransactions = records;
      assert.equal(options.session, transactionSession);
    };
    TokenRedemption.create = async (records, options) => {
      assert.equal(options.session, transactionSession);
      redemptionDocument = records[0];
      return [records[0]];
    };

    const res = response();
    await redeemToken({
      user: { userId: ids.painter, role: "PAINTER" },
      body: { tokenId: token.tokenId, painterId: ids.dealer, dealerId: ids.painter },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.rewardPoints, 120);
    assert.equal(res.body.dealerRewardPoints, 40);
    assert.equal(res.body.cashReward, 15);
    assert.equal(res.body.dealerCashReward, 5);
    assert.deepEqual(walletCredits.map(({ filter }) => String(filter.user)), [ids.painter, ids.dealer]);
    assert.deepEqual(walletCredits.map(({ update }) => update.$inc.currentPoints), [120, 40]);
    assert.deepEqual(walletCredits.map(({ update }) => update.$inc.currentCashBalance), [15, 5]);
    assert.equal(insertedTransactions.length, 4);
    assert.deepEqual([...new Set(insertedTransactions.map(({ user }) => String(user)))], [ids.painter, ids.dealer]);
    assert.equal(redemptionDocument.painter, ids.painter);
    assert.equal(redemptionDocument.dealer, ids.dealer);
    assert.equal(redemptionDocument.tokenCash, 20);
  } finally {
    mongoose.startSession = originals.startSession;
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
    GeneratedToken.findOneAndUpdate = originals.tokenFindOneAndUpdate;
    PainterProfile.findOne = originals.profileFindOne;
    RewardWallet.findOneAndUpdate = originals.walletUpdate;
    RewardTransaction.insertMany = originals.transactionsInsert;
    TokenRedemption.create = originals.redemptionCreate;
  }
});

test("rejects reused tokens before touching either wallet", async () => {
  const originals = {
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
    walletUpdate: RewardWallet.findOneAndUpdate,
  };
  try {
    User.findOne = () => ({
      select: async () => ({ status: "ACTIVE" }),
    });
    GeneratedToken.findOne = async () => ({
      status: "Used",
      expiresAt: new Date(Date.now() + 60_000),
    });
    RewardWallet.findOneAndUpdate = async () => assert.fail("Used token cannot credit a wallet");
    const res = response();
    await redeemToken({
      user: { userId: "507f1f77bcf86cd799439011", role: "PAINTER" },
      body: { tokenId: "OS-TK-REUSED" },
    }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.scanStatus, "DUPLICATE");
  } finally {
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
    RewardWallet.findOneAndUpdate = originals.walletUpdate;
  }
});

test("rejects non-active painters before loading a token", async () => {
  const originals = {
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
  };
  try {
    User.findOne = () => ({
      select: async () => ({ status: "PENDING" }),
    });
    GeneratedToken.findOne = async () => {
      assert.fail("A non-active painter must not reach token redemption");
    };

    const res = response();
    await redeemToken({
      user: { userId: "507f1f77bcf86cd799439011", role: "PAINTER" },
      body: { tokenId: "OS-TK-NOT-ACTIVE" },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.match(res.body.message, /Active painter/);
  } finally {
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
  }
});

test("concurrent scans atomically credit both wallets only once", async () => {
  const ids = {
    painter: "507f1f77bcf86cd799439021",
    dealer: "507f1f77bcf86cd799439022",
    product: "507f1f77bcf86cd799439023",
    token: "507f1f77bcf86cd799439024",
  };
  const originals = {
    startSession: mongoose.startSession,
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
    tokenFindOneAndUpdate: GeneratedToken.findOneAndUpdate,
    profileFindOne: PainterProfile.findOne,
    walletUpdate: RewardWallet.findOneAndUpdate,
    transactionsInsert: RewardTransaction.insertMany,
    redemptionCreate: TokenRedemption.create,
  };
  const token = {
    _id: ids.token,
    tokenId: "OS-TK-CONCURRENT",
    product: ids.product,
    productName: "Classic Interior Emulsion",
    bucketSize: "20 LTR",
    painterPoints: 120,
    dealerPoints: 40,
    totalCashback: 0,
    painterCashback: 0,
    dealerCashback: 0,
    status: "Not Used",
    expiresAt: new Date(Date.now() + 60_000),
  };
  let claimed = false;
  let walletUpdateCount = 0;
  let transactionCount = 0;
  let redemptionCount = 0;
  try {
    mongoose.startSession = async () => ({
      async withTransaction(callback) {
        await callback();
      },
      async endSession() {},
    });
    User.findOne = (filter) => ({
      select: async () => filter.role === "PAINTER"
        ? { _id: ids.painter, name: "Painter", mobile: "1111111111", status: "ACTIVE" }
        : { _id: ids.dealer, name: "Dealer", mobile: "2222222222", status: "ACTIVE" },
    });
    GeneratedToken.findOne = () => ({
      ...token,
      select: async () => ({
        ...token,
        status: claimed ? "Used" : "Not Used",
      }),
    });
    GeneratedToken.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.status, "Not Used");
      if (claimed) return null;
      claimed = true;
      return { ...token, ...update.$set };
    };
    PainterProfile.findOne = () => ({
      select: () => ({
        lean: async () => ({
          registrationSource: { type: "DEALER", referenceId: ids.dealer },
        }),
      }),
    });
    RewardWallet.findOneAndUpdate = async () => {
      walletUpdateCount += 1;
    };
    RewardTransaction.insertMany = async (records) => {
      transactionCount += records.length;
    };
    TokenRedemption.create = async (records) => {
      redemptionCount += records.length;
      return records;
    };

    const requests = [response(), response()];
    await Promise.all(requests.map((res) => redeemToken({
      user: { userId: ids.painter, role: "PAINTER" },
      body: { tokenId: token.tokenId },
    }, res)));

    assert.deepEqual(requests.map((res) => res.statusCode).sort(), [200, 409]);
    assert.equal(requests.filter((res) => res.body.scanStatus === "DUPLICATE").length, 1);
    assert.equal(walletUpdateCount, 2);
    assert.equal(transactionCount, 2);
    assert.equal(redemptionCount, 1);
  } finally {
    mongoose.startSession = originals.startSession;
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
    GeneratedToken.findOneAndUpdate = originals.tokenFindOneAndUpdate;
    PainterProfile.findOne = originals.profileFindOne;
    RewardWallet.findOneAndUpdate = originals.walletUpdate;
    RewardTransaction.insertMany = originals.transactionsInsert;
    TokenRedemption.create = originals.redemptionCreate;
  }
});

test("rejects a linked dealer that is not active", async () => {
  const originals = {
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
    profileFindOne: PainterProfile.findOne,
    startSession: mongoose.startSession,
  };
  try {
    User.findOne = (filter) => ({
      select: async () => filter.role === "PAINTER"
        ? { _id: "507f1f77bcf86cd799439041", status: "ACTIVE" }
        : { _id: "507f1f77bcf86cd799439042", status: "PENDING" },
    });
    GeneratedToken.findOne = async () => ({
      status: "Not Used",
      expiresAt: new Date(Date.now() + 60_000),
    });
    PainterProfile.findOne = () => ({
      select: () => ({
        lean: async () => ({
          registrationSource: {
            type: "DEALER",
            referenceId: "507f1f77bcf86cd799439042",
          },
        }),
      }),
    });
    mongoose.startSession = async () => {
      assert.fail("A non-active dealer must be rejected before starting a transaction");
    };

    const res = response();
    await redeemToken({
      user: { userId: "507f1f77bcf86cd799439041", role: "PAINTER" },
      body: { tokenId: "OS-TK-INACTIVE-DEALER" },
    }, res);

    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /linked dealer account is unavailable/);
  } finally {
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
    PainterProfile.findOne = originals.profileFindOne;
    mongoose.startSession = originals.startSession;
  }
});

test("reports expiry instead of a duplicate when expiry wins the atomic claim race", async () => {
  const originals = {
    startSession: mongoose.startSession,
    userFindOne: User.findOne,
    tokenFindOne: GeneratedToken.findOne,
    tokenFindOneAndUpdate: GeneratedToken.findOneAndUpdate,
    tokenUpdateOne: GeneratedToken.updateOne,
    profileFindOne: PainterProfile.findOne,
  };
  const token = {
    _id: "507f1f77bcf86cd799439051",
    tokenId: "OS-TK-EXPIRY-RACE",
    status: "Not Used",
    expiresAt: new Date(Date.now() + 60_000),
  };
  let tokenLookups = 0;
  let expiryMarked = false;
  try {
    mongoose.startSession = async () => ({
      async withTransaction(callback) {
        await callback();
      },
      async endSession() {},
    });
    User.findOne = (filter) => ({
      select: async () => filter.role === "PAINTER"
        ? { _id: "507f1f77bcf86cd799439052", status: "ACTIVE" }
        : { _id: "507f1f77bcf86cd799439053", status: "ACTIVE" },
    });
    GeneratedToken.findOne = () => {
      tokenLookups += 1;
      if (tokenLookups === 1) return Promise.resolve(token);
      return {
        select: async () => ({
          ...token,
          expiresAt: new Date(Date.now() - 1_000),
        }),
      };
    };
    GeneratedToken.findOneAndUpdate = async () => null;
    GeneratedToken.updateOne = async (filter) => {
      assert.equal(filter.status, "Not Used");
      expiryMarked = true;
    };
    PainterProfile.findOne = () => ({
      select: () => ({
        lean: async () => ({
          registrationSource: {
            type: "DEALER",
            referenceId: "507f1f77bcf86cd799439053",
          },
        }),
      }),
    });

    const res = response();
    await redeemToken({
      user: { userId: "507f1f77bcf86cd799439052", role: "PAINTER" },
      body: { tokenId: token.tokenId },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.scanStatus, "INVALID");
    assert.match(res.body.message, /expired/);
    assert.equal(expiryMarked, true);
  } finally {
    mongoose.startSession = originals.startSession;
    User.findOne = originals.userFindOne;
    GeneratedToken.findOne = originals.tokenFindOne;
    GeneratedToken.findOneAndUpdate = originals.tokenFindOneAndUpdate;
    GeneratedToken.updateOne = originals.tokenUpdateOne;
    PainterProfile.findOne = originals.profileFindOne;
  }
});
