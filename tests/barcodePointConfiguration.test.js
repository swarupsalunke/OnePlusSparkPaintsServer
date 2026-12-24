const { createHash } = require("crypto");
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const PainterBarcodeScan = require("../models/painter/PainterBarcodeScan");
const PainterProfile = require("../models/painter/PainterProfile");
const Product = require("../models/superadmin/Product");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const RewardWallet = require("../models/superadmin/RewardWallet");
const TokenPointConfiguration = require("../models/superadmin/TokenPointConfiguration");
const User = require("../models/superadmin/User");
const painterTierRewardService = require("../utils/painterTierRewardService");
const { verifyBarcodeScan } = require("../controllers/painter/barcodeScanController");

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

test("first valid barcode scan credits configured Painter and linked Dealer shares once", async () => {
  const ids = {
    painter: "507f1f77bcf86cd799439031",
    dealer: "507f1f77bcf86cd799439032",
    product: "507f1f77bcf86cd799439033",
  };
  const originals = {
    startSession: mongoose.startSession,
    scanFindOne: PainterBarcodeScan.findOne,
    scanCreate: PainterBarcodeScan.create,
    profileFindOne: PainterProfile.findOne,
    productFindOne: Product.findOne,
    configFind: TokenPointConfiguration.find,
    walletUpdate: RewardWallet.findOneAndUpdate,
    transactionFindOne: RewardTransaction.findOne,
    transactionInsertMany: RewardTransaction.insertMany,
    userFindOne: User.findOne,
    userFindById: User.findById,
    tierCredit: painterTierRewardService.creditPainterTierRewards,
  };
  const walletCredits = [];
  let insertedTransactions = [];
  let sessionUsed;
  let validScan = null;
  let scanCreationCount = 0;
  const product = {
    _id: ids.product,
    productName: "Classic Interior Emulsion",
    packingSize: "20 LTR",
    barcode: "A0-A0-A0",
    sku: "CLASSIC-20",
    category: "Paint",
    subCategory: "Interior",
    mrp: 1000,
  };
  const configuration = {
    productKey: "classic interior emulsion",
    productName: "Classic Interior Emulsion",
    aliases: [],
    bucketSize: "20 LTR",
    painterPoints: 120,
    dealerPoints: 40,
    painterCashback: 15,
    dealerCashback: 5,
    isActive: true,
  };

  try {
    mongoose.startSession = async () => ({
      async withTransaction(callback) {
        sessionUsed = this;
        await callback();
      },
      async endSession() {},
    });
    PainterBarcodeScan.findOne = async () => validScan;
    PainterBarcodeScan.create = async (records, options) => {
      scanCreationCount += 1;
      if (Array.isArray(records)) {
        assert.equal(options.session, sessionUsed);
        validScan = { _id: "scan-1", ...records[0] };
        return [validScan];
      }
      return { _id: "scan-duplicate", ...records };
    };
    PainterProfile.findOne = () => ({
      select: () => ({
        lean: async () => ({
          registrationSource: { type: "DEALER", referenceId: ids.dealer },
        }),
      }),
    });
    Product.findOne = async () => product;
    TokenPointConfiguration.find = () => ({
      lean: async () => [configuration],
    });
    RewardWallet.findOneAndUpdate = async (filter, update, options) => {
      walletCredits.push({ filter, update, options });
      assert.equal(options.session, sessionUsed);
    };
    RewardTransaction.findOne = (filter) => ({
      sort: async () => filter.rewardType === "POINTS"
        ? { points: 120 }
        : { cashAmount: 15 },
    });
    RewardTransaction.insertMany = async (records, options) => {
      insertedTransactions = records;
      assert.equal(options.session, sessionUsed);
    };
    User.findOne = (filter) => ({
      select: async () => ({
        _id: filter.role === "PAINTER" ? ids.painter : ids.dealer,
        status: "ACTIVE",
      }),
    });
    User.findById = async () => null;
    painterTierRewardService.creditPainterTierRewards = async () => {};

    const req = {
      user: { userId: ids.painter },
      body: { scanCode: product.barcode, scanType: "BARCODE" },
    };
    const firstResponse = response();
    await verifyBarcodeScan(req, firstResponse);

    assert.equal(firstResponse.statusCode, 200);
    assert.equal(firstResponse.body.scanStatus, "VALID");
    assert.equal(firstResponse.body.rewardPoints, 120);
    assert.equal(firstResponse.body.dealerRewardPoints, 40);
    assert.equal(firstResponse.body.cashReward, 15);
    assert.equal(firstResponse.body.dealerCashReward, 5);
    assert.equal(
      validScan.rewardKey,
      createHash("sha256").update(`${ids.painter}:${product.barcode}`).digest("hex")
    );
    assert.deepEqual(
      walletCredits.map(({ filter }) => String(filter.user)),
      [ids.painter, ids.dealer]
    );
    assert.deepEqual(
      walletCredits.map(({ update }) => [
        update.$inc.currentPoints,
        update.$inc.currentCashBalance,
        update.$inc.lifetimeEarnings,
      ]),
      [[120, 15, 135], [40, 5, 45]]
    );
    assert.equal(insertedTransactions.length, 4);
    assert.deepEqual(
      insertedTransactions.map(({ userType, rewardType, points, cashAmount }) => [
        userType,
        rewardType,
        points,
        cashAmount,
      ]),
      [
        ["PAINTER", "POINTS", 120, 0],
        ["DEALER", "POINTS", 40, 0],
        ["PAINTER", "CASH", 0, 15],
        ["DEALER", "CASH", 0, 5],
      ]
    );

    const duplicateResponse = response();
    await verifyBarcodeScan(req, duplicateResponse);
    assert.equal(duplicateResponse.body.scanStatus, "DUPLICATE");
    assert.equal(duplicateResponse.body.rewardPoints, 120);
    assert.equal(duplicateResponse.body.cashReward, 15);
    assert.equal(walletCredits.length, 2);
    assert.equal(scanCreationCount, 2);
  } finally {
    mongoose.startSession = originals.startSession;
    PainterBarcodeScan.findOne = originals.scanFindOne;
    PainterBarcodeScan.create = originals.scanCreate;
    PainterProfile.findOne = originals.profileFindOne;
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configFind;
    RewardWallet.findOneAndUpdate = originals.walletUpdate;
    RewardTransaction.findOne = originals.transactionFindOne;
    RewardTransaction.insertMany = originals.transactionInsertMany;
    User.findOne = originals.userFindOne;
    User.findById = originals.userFindById;
    painterTierRewardService.creditPainterTierRewards = originals.tierCredit;
  }
});

test("valid product scan without an active point configuration grants no rewards", async () => {
  const originals = {
    startSession: mongoose.startSession,
    scanFindOne: PainterBarcodeScan.findOne,
    scanCreate: PainterBarcodeScan.create,
    productFindOne: Product.findOne,
    configFind: TokenPointConfiguration.find,
    walletUpdate: RewardWallet.findOneAndUpdate,
    transactionInsertMany: RewardTransaction.insertMany,
    userFindOne: User.findOne,
    userFindById: User.findById,
  };
  try {
    mongoose.startSession = async () => ({
      async withTransaction(callback) {
        await callback();
      },
      async endSession() {},
    });
    PainterBarcodeScan.findOne = async () => null;
    PainterBarcodeScan.create = async (records) => [{ _id: "scan-no-config", ...records[0] }];
    Product.findOne = async () => ({
      _id: "507f1f77bcf86cd799439041",
      productName: "Unconfigured Paint",
      packingSize: "5 LTR",
      barcode: "B0-B0-B0",
    });
    TokenPointConfiguration.find = () => ({
      lean: async () => [],
    });
    RewardWallet.findOneAndUpdate = async () => {
      assert.fail("A wallet must not be credited without an active configuration");
    };
    RewardTransaction.insertMany = async () => {
      assert.fail("Reward transactions must not be created without an active configuration");
    };
    User.findOne = () => ({
      select: async () => ({ status: "ACTIVE" }),
    });
    User.findById = async () => null;

    const res = response();
    await verifyBarcodeScan({
      user: { userId: "507f1f77bcf86cd799439042" },
      body: { scanCode: "B0-B0-B0", scanType: "BARCODE" },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.scanStatus, "VALID");
    assert.equal(res.body.rewardPoints, 0);
    assert.equal(res.body.dealerRewardPoints, 0);
    assert.equal(res.body.cashReward, 0);
    assert.equal(res.body.dealerCashReward, 0);
  } finally {
    mongoose.startSession = originals.startSession;
    PainterBarcodeScan.findOne = originals.scanFindOne;
    PainterBarcodeScan.create = originals.scanCreate;
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configFind;
    RewardWallet.findOneAndUpdate = originals.walletUpdate;
    RewardTransaction.insertMany = originals.transactionInsertMany;
    User.findOne = originals.userFindOne;
    User.findById = originals.userFindById;
  }
});
