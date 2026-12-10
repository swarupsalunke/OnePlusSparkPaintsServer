const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const RedemptionRequest = require("../models/painter/RedemptionRequest");

let transactions = [];
let scans = [];
let wallet = null;
let dashboardWallet = null;

class MockQuery {
  constructor(value) {
    this.value = value;
  }

  select() {
    return this;
  }

  sort() {
    return this;
  }

  lean() {
    return Promise.resolve(this.value);
  }
}

const analyticsControllerPath = path.resolve(
  __dirname,
  "../controllers/painter/painterRewardAnalyticsController.js"
);
const ledgerControllerPath = path.resolve(
  __dirname,
  "../controllers/painter/walletLedgerController.js"
);
const dashboardControllerPath = path.resolve(
  __dirname,
  "../controllers/painter/painterRewardDashboardController.js"
);
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    request === "../../models/superadmin/RewardTransaction" &&
    [
      analyticsControllerPath,
      ledgerControllerPath,
      dashboardControllerPath,
    ].includes(parent?.filename)
  ) {
    return { find: () => new MockQuery(transactions) };
  }

  if (
    request === "../../models/painter/PainterBarcodeScan" &&
    parent?.filename === analyticsControllerPath
  ) {
    return { find: () => new MockQuery(scans) };
  }

  if (
    request === "../../models/superadmin/RewardWallet" &&
    [ledgerControllerPath, dashboardControllerPath].includes(parent?.filename)
  ) {
    return {
      findOne: () => ({
        lean: () =>
          Promise.resolve(
            parent.filename === dashboardControllerPath
              ? dashboardWallet
              : wallet
          ),
      }),
    };
  }

  return originalLoad.call(this, request, parent, isMain);
};

const { getPainterRewardAnalytics } = require(analyticsControllerPath);
const { getPainterWalletLedger } = require(ledgerControllerPath);
const { getPainterRewardDashboard } = require(dashboardControllerPath);
Module._load = originalLoad;

const invoke = async (handler) => {
  const result = {};
  const response = {
    status(code) {
      result.status = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };

  await handler({ user: { _id: "painter-1" } }, response);
  return result;
};

test("reward analytics ignores unposted credits and deduplicates verified scans", async () => {
  const now = new Date();
  transactions = [
    {
      _id: "earned-1",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "COMPLETED",
      points: 12,
      reference: "scan-1",
      createdAt: now,
    },
    {
      _id: "earned-2",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "COMPLETED",
      points: 8,
      createdAt: now,
    },
    {
      _id: "approved",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "APPROVED",
      points: 100,
      createdAt: now,
    },
    {
      _id: "pending",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "PENDING",
      points: 30,
      createdAt: now,
    },
    {
      _id: "manual-deduction",
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      status: "COMPLETED",
      points: 20,
      description: "Manual adjustment",
      createdAt: now,
    },
    {
      _id: "redemption",
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      status: "COMPLETED",
      points: 3,
      description: "Redemption processed: R1",
      createdAt: now,
    },
    {
      _id: "reversed-redemption",
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      status: "COMPLETED",
      points: 4,
      description: "Redemption processed: R2",
      createdAt: now,
    },
    {
      _id: "reversal",
      rewardType: "POINTS",
      transactionType: "REVERSE",
      status: "REVERSED",
      points: 4,
      reference: "reversed-redemption",
      createdAt: now,
    },
  ];
  scans = [
    { scanCode: "scan-1", createdAt: now },
    { scanCode: "scan-1", createdAt: now },
  ];

  const result = await invoke(getPainterRewardAnalytics);
  const analytics = result.body.analytics;

  assert.equal(result.status, 200);
  assert.equal(analytics.monthlyRewards[5].rewardsEarned, 20);
  assert.equal(analytics.monthlyScans[5].scans, 1);
  assert.equal(analytics.averageRewardPerScan, 12);
  assert.equal(analytics.redemptionRate, 15);
});

test("wallet ledger signs reversals and reports separate point and cash totals", async () => {
  transactions = [
    {
      _id: "credit",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "COMPLETED",
      points: 100,
      cashAmount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      _id: "reversed-deduction",
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      status: "REVERSED",
      points: 20,
      cashAmount: 0,
      description: "Redemption processed: R1",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
    {
      _id: "deduction-reversal",
      rewardType: "POINTS",
      transactionType: "REVERSE",
      status: "REVERSED",
      points: 20,
      cashAmount: 0,
      reference: "reversed-deduction",
      createdAt: new Date("2026-01-03T00:00:00Z"),
    },
    {
      _id: "reversed-cash-credit",
      rewardType: "CASH",
      transactionType: "ADD",
      status: "REVERSED",
      points: 0,
      cashAmount: 50,
      createdAt: new Date("2026-01-04T00:00:00Z"),
    },
    {
      _id: "cash-credit-reversal",
      rewardType: "CASH",
      transactionType: "REVERSE",
      status: "REVERSED",
      points: 0,
      cashAmount: 50,
      reference: "reversed-cash-credit",
      createdAt: new Date("2026-01-05T00:00:00Z"),
    },
    {
      _id: "completed-redemption",
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      status: "COMPLETED",
      points: 5,
      cashAmount: 0,
      description: "Redemption processed: R2",
      createdAt: new Date("2026-01-06T00:00:00Z"),
    },
    {
      _id: "pending-credit",
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "PENDING",
      points: 7,
      cashAmount: 0,
      createdAt: new Date("2026-01-07T00:00:00Z"),
    },
  ];
  wallet = {
    currentPoints: 95,
    currentCashBalance: 0,
    lifetimeEarnings: 105,
    redeemedAmount: 0,
  };

  const result = await invoke(getPainterWalletLedger);
  const ledger = result.body.ledger;

  assert.equal(result.status, 200);
  assert.deepEqual(
    ledger.map((entry) => entry.points),
    [100, -20, 20, 0, 0, -5, 0]
  );
  assert.equal(ledger.at(-1).pointsBalance, 95);
  assert.equal(ledger.at(-1).cashBalance, 0);
  assert.equal(result.body.summary.lifetimePointsEarned, 100);
  assert.equal(result.body.summary.lifetimeCashEarned, 0);
  assert.equal(result.body.summary.redeemedPoints, 5);
  assert.equal(result.body.summary.redeemedCash, 0);
});

test("reward dashboard separates lifetime units and counts unposted credits", async () => {
  const now = new Date();
  transactions = [
    {
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "COMPLETED",
      points: 10,
      createdAt: now,
    },
    {
      rewardType: "CASH",
      transactionType: "ADD",
      status: "RELEASED",
      cashAmount: 5,
      createdAt: now,
    },
    {
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "APPROVED",
      points: 30,
      createdAt: now,
    },
    {
      rewardType: "CASH",
      transactionType: "ADD",
      status: "PENDING",
      cashAmount: 2,
      createdAt: now,
    },
    {
      rewardType: "POINTS",
      transactionType: "ADD",
      status: "REVERSED",
      points: 50,
      createdAt: now,
    },
  ];
  dashboardWallet = {
    currentPoints: 10,
    currentCashBalance: 5,
    pendingRewards: 32,
    lifetimeEarnings: 15,
  };

  const result = await invoke(getPainterRewardDashboard);
  const { summary, monthlyRewards, rewardSplit } = result.body;

  assert.equal(result.status, 200);
  assert.equal(summary.pendingCreditCount, 2);
  assert.equal(summary.lifetimePointsEarned, 10);
  assert.equal(summary.lifetimeCashEarned, 5);
  assert.equal(monthlyRewards[5].value, 10);
  assert.equal(rewardSplit.points, 25);
  assert.equal(rewardSplit.cash, 25);
  assert.equal(rewardSplit.pending, 50);
});

test("redemption model rejects zero amounts and fractional point requests", async () => {
  const request = {
    painter: "507f1f77bcf86cd799439011",
    requestId: "RED-test",
    payoutAccount: "test account",
  };

  await new RedemptionRequest({
    ...request,
    rewardType: "POINTS",
    requestedAmount: 12,
  }).validate();

  await assert.rejects(
    new RedemptionRequest({
      ...request,
      rewardType: "POINTS",
      requestedAmount: 1.5,
    }).validate(),
    (error) => Boolean(error.errors.requestedAmount)
  );
  await assert.rejects(
    new RedemptionRequest({
      ...request,
      rewardType: "CASH",
      requestedAmount: 0,
    }).validate(),
    (error) => Boolean(error.errors.requestedAmount)
  );
});
