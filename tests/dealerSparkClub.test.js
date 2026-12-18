const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const PainterProfile = require("../models/painter/PainterProfile");
const PainterRegistration = require("../models/salesExecutive/PainterRegistration");
const RewardWallet = require("../models/superadmin/RewardWallet");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const controller = require("../controllers/dealer/dealerSparkClubController");

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("Dealer Painter rewards only read the selected Painter's Spark Club ledger", async () => {
  const originalProfileFindOne = PainterProfile.findOne;
  const originalWalletFindOne = RewardWallet.findOne;
  const originalTransactionFind = RewardTransaction.find;
  const dealerId = new mongoose.Types.ObjectId();
  const painterId = new mongoose.Types.ObjectId();
  let walletFilter;
  let transactionFilter;

  PainterProfile.findOne = (filter) => ({
    select() { return this; },
    lean: async () => {
      assert.equal(filter.painterId, painterId.toString());
      assert.equal(filter["registrationSource.type"], "DEALER");
      assert.equal(filter["registrationSource.referenceId"], String(dealerId));
      return { _id: new mongoose.Types.ObjectId() };
    },
  });
  RewardWallet.findOne = (filter) => {
    walletFilter = filter;
    return { lean: async () => ({ currentPoints: 25, currentCashBalance: 10 }) };
  };
  RewardTransaction.find = (filter) => {
    transactionFilter = filter;
    return {
      sort() { return this; },
      lean: async () => [],
    };
  };

  try {
    const res = response();
    await controller.getDealerPainterRewards({
      user: { userId: dealerId },
      params: { painterId: String(painterId) },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ledgerType, "PAINTER_SPARK_CLUB");
    assert.deepEqual(walletFilter, { user: String(painterId), userType: "PAINTER" });
    assert.deepEqual(transactionFilter, { user: String(painterId), userType: "PAINTER" });
  } finally {
    PainterProfile.findOne = originalProfileFindOne;
    RewardWallet.findOne = originalWalletFindOne;
    RewardTransaction.find = originalTransactionFind;
  }
});

test("Dealer cannot retrieve a Painter ledger outside the Dealer's registered Painter scope", async () => {
  const originalProfileFindOne = PainterProfile.findOne;
  const originalWalletFindOne = RewardWallet.findOne;
  const originalTransactionFind = RewardTransaction.find;
  let ledgerQueried = false;

  PainterProfile.findOne = () => ({
    select() { return this; },
    lean: async () => null,
  });
  RewardWallet.findOne = () => {
    ledgerQueried = true;
    return { lean: async () => null };
  };
  RewardTransaction.find = () => {
    ledgerQueried = true;
    return { sort() { return this; }, lean: async () => [] };
  };

  try {
    const res = response();
    await controller.getDealerPainterRewards({
      user: { userId: new mongoose.Types.ObjectId() },
      params: { painterId: new mongoose.Types.ObjectId().toString() },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.equal(ledgerQueried, false);
  } finally {
    PainterProfile.findOne = originalProfileFindOne;
    RewardWallet.findOne = originalWalletFindOne;
    RewardTransaction.find = originalTransactionFind;
  }
});

test("Dealer-origin Painter registrations are supported without changing Dealer wallets", () => {
  assert.ok(PainterRegistration.schema.path("registrationSource.type").enumValues.includes("DEALER"));
  assert.ok(RewardWallet.schema.path("userType").enumValues.includes("DEALER"));
  assert.ok(RewardWallet.schema.path("userType").enumValues.includes("PAINTER"));
});

test("New Dealer Painter registrations retain Dealer attribution and wait for KYC review", async () => {
  const originalUserFindOne = User.findOne;
  const originalRegistrationFindOne = PainterRegistration.findOne;
  const originalRegistrationCreate = PainterRegistration.create;
  const dealerId = new mongoose.Types.ObjectId();
  const dealer = { _id: dealerId, name: "Dealer One" };
  let created;
  const query = (value) => ({
    select() { return this; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  });

  User.findOne = (filter) => query(filter._id ? dealer : null);
  PainterRegistration.findOne = () => query(null);
  PainterRegistration.create = async (data) => {
    created = data;
    return data;
  };

  try {
    const res = response();
    await controller.createDealerPainterRegistration({
      user: { userId: dealerId },
      body: {
        name: "Painter One",
        mobile: "9876543210",
        email: "painter@example.com",
        address: "Main Road",
        city: "Pune",
        serviceableArea: "Pune",
        experience: "5",
        specialization: "Interior",
        bankAccountNumber: "123456789",
        ifscCode: "abcd0123456",
      },
      files: {
        aadhaar: [{ path: "aadhaar.pdf" }],
        profilePhoto: [{ path: "profile.png" }],
        passbook: [{ path: "passbook.pdf" }],
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(created.registrationSource.type, "DEALER");
    assert.equal(created.registrationSource.referenceId, String(dealerId));
    assert.equal(created.registrationSource.name, dealer.name);
    assert.equal(created.status, "PENDING");
    assert.equal(created.ifscCode, "ABCD0123456");
  } finally {
    User.findOne = originalUserFindOne;
    PainterRegistration.findOne = originalRegistrationFindOne;
    PainterRegistration.create = originalRegistrationCreate;
  }
});
