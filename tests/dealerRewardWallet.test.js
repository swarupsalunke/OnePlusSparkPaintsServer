const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const RewardWallet = require("../models/superadmin/RewardWallet");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const routes = require("../routes/dealer/dealerRewardWalletRoutes");
const adminRoutes = require("../routes/superadmin/rewardRoutes");
const { createRedemptionRequest } = require("../controllers/dealer/dealerRewardRedemptionController");

test("dealer wallet and transactions are scoped to the authenticated dealer", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalWalletFindOneAndUpdate = RewardWallet.findOneAndUpdate;
  const originalTransactions = RewardTransaction.find;
  const dealerId = "507f1f77bcf86cd799439011";
  const otherId = "507f1f77bcf86cd799439012";
  process.env.JWT_SECRET = "dealer-wallet-test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api/dealer/reward-wallet", routes);
  app.use("/api/rewards", adminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    RewardWallet.findOneAndUpdate = async (filter, update, options) => {
      assert.deepEqual(filter, { user: dealerId, userType: "DEALER" });
      assert.deepEqual(update, { $setOnInsert: { user: dealerId, userType: "DEALER" } });
      assert.deepEqual(options, { new: true, upsert: true, setDefaultsOnInsert: true });
      return {
        user: dealerId,
        userType: "DEALER",
        currentPoints: 0,
        currentCashBalance: 0,
        lifetimeEarnings: 0,
        redeemedAmount: 0,
        pendingRewards: 0,
      };
    };
    RewardTransaction.find = (filter) => {
      assert.deepEqual(filter, { user: dealerId, userType: "DEALER" });
      return { sort: async () => [{ points: 4 }] };
    };
    const base = `http://127.0.0.1:${server.address().port}/api/dealer/reward-wallet`;
    const token = jwt.sign({ userId: dealerId, role: "DEALER" }, process.env.JWT_SECRET);
    const headers = { Authorization: `Bearer ${token}` };

    assert.equal((await fetch(base)).status, 401);
    const otherRole = jwt.sign({ userId: dealerId, role: "PAINTER" }, process.env.JWT_SECRET);
    assert.equal((await fetch(base, { headers: { Authorization: `Bearer ${otherRole}` } })).status, 403);
    const wallet = await fetch(`${base}?userId=${otherId}`, { headers });
    const walletData = await wallet.json();
    assert.equal(walletData.wallet.currentPoints, 0);
    assert.equal(walletData.wallet.userType, "DEALER");
    const transactions = await fetch(`${base}/transactions?userId=${otherId}`, { headers });
    assert.equal((await transactions.json()).transactions[0].points, 4);

    const adminBase = `http://127.0.0.1:${server.address().port}/api/rewards`;
    for (const [method, path] of [
      ["GET", "/dashboard"], ["GET", `/wallet/${otherId}`], ["GET", "/transactions"],
      ["POST", "/points/add"], ["POST", "/points/deduct"], ["POST", "/cash/add"], ["POST", "/cash/deduct"],
    ]) {
      assert.equal((await fetch(`${adminBase}${path}`, { method })).status, 401);
      assert.equal((await fetch(`${adminBase}${path}`, { method, headers })).status, 403);
    }
    const admin = jwt.sign({ userId: dealerId, role: "SUPER_ADMIN" }, process.env.JWT_SECRET);
    const invalidRequest = await fetch(`${adminBase}/points/add`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(invalidRequest.status, 400);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    RewardWallet.findOneAndUpdate = originalWalletFindOneAndUpdate;
    RewardTransaction.find = originalTransactions;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("redemption rejects non-finite amounts", async () => {
  const originalWallet = RewardWallet.findOne;
  try {
    RewardWallet.findOne = async () => ({ currentPoints: 100, currentCashBalance: 100 });
    for (const body of [
      { rewardType: "POINTS", points: "invalid" },
      { rewardType: "CASH", cashAmount: "Infinity" },
    ]) {
      const res = {
        status(code) { this.statusCode = code; return this; },
        json(result) { this.body = result; return this; },
      };
      await createRedemptionRequest({ user: { userId: "dealer" }, body }, res);
      assert.equal(res.statusCode, 400);
    }
  } finally {
    RewardWallet.findOne = originalWallet;
  }
});
