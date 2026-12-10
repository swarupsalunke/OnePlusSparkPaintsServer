const test = require("node:test");
const assert = require("node:assert/strict");
const DealerOrder = require("../models/dealer/DealerOrder");
const LoyaltyTier = require("../models/superadmin/loyaltyTierModel");
const { getDealerLoyaltyTier } = require("../controllers/dealer/dealerLoyaltyTierController");
const express = require("express");
const jwt = require("jsonwebtoken");
const loyaltyTierRoutes = require("../routes/superadmin/loyaltyTierRoutes");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("dealer tier uses configured purchase thresholds without assigning unearned tiers", async () => {
  const findOrders = DealerOrder.find;
  const findTiers = LoyaltyTier.find;
  let purchase = 0;
  let tiers = [];
  try {
    DealerOrder.find = (filter) => {
      assert.deepEqual(filter, { dealer: "dealer-1", status: { $ne: "Cancelled" } });
      return { select: async () => [{ totalAmount: purchase }] };
    };
    LoyaltyTier.find = (filter) => {
      assert.equal(filter.applicableTo, "DEALER");
      assert.equal(filter.status, "ACTIVE");
      assert.equal(filter.$and.length, 2);
      assert.ok(filter.$and[0].$or[1].effectiveFrom.$lte instanceof Date);
      assert.ok(filter.$and[1].$or[1].effectiveTo.$gte instanceof Date);
      assert.equal(filter.$and[0].$or[1].effectiveFrom.$lte.getUTCHours(), 23);
      assert.equal(filter.$and[1].$or[1].effectiveTo.$gte.getUTCHours(), 0);
      return { sort: async () => tiers };
    };
    const invoke = async () => {
      const res = response();
      await getDealerLoyaltyTier({ user: { userId: "dealer-1" } }, res);
      assert.equal(res.statusCode, 200);
      return res.body.data;
    };

    const empty = await invoke();
    assert.equal(empty.tierCount, 0);
    assert.equal(empty.currentTier, null);
    assert.equal(empty.nextTier, null);
    assert.equal(empty.progressPercentage, 0);

    tiers = [
      { tierName: "Configured Start", level: 1, minPurchase: 100 },
      { tierName: "Configured Next", level: 2, minPurchase: 300 },
    ];
    purchase = 40;
    const unqualified = await invoke();
    assert.equal(unqualified.currentTier, null);
    assert.equal(unqualified.nextTier.tierName, "Configured Start");
    assert.equal(unqualified.progressPercentage, 40);
    assert.equal(unqualified.achievementPercentage, 0);

    purchase = 200;
    const middle = await invoke();
    assert.equal(middle.currentTier.tierName, "Configured Start");
    assert.equal(middle.nextTier.tierName, "Configured Next");
    assert.equal(middle.progressPercentage, 50);
    assert.equal(middle.achievementPercentage, 100);

    purchase = 300;
    const highest = await invoke();
    assert.equal(highest.currentTier.tierName, "Configured Next");
    assert.equal(highest.nextTier, null);
    assert.equal(highest.progressPercentage, 100);

    tiers = [{ tierName: "Zero threshold", level: 1, minPurchase: 0 }];
    purchase = 0;
    const zero = await invoke();
    assert.equal(zero.currentTier.tierName, "Zero threshold");
    assert.equal(zero.achievementPercentage, 100);
  } finally {
    DealerOrder.find = findOrders;
    LoyaltyTier.find = findTiers;
  }
});

test("loyalty configuration is restricted to authorised management roles", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const findTiers = LoyaltyTier.find;
  process.env.JWT_SECRET = "dealer-loyalty-test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api/loyalty-tiers", loyaltyTierRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    LoyaltyTier.find = () => ({ sort: async () => [] });
    const url = `http://127.0.0.1:${server.address().port}/api/loyalty-tiers`;
    const dealer = jwt.sign({ userId: "dealer", role: "DEALER" }, process.env.JWT_SECRET);
    const admin = jwt.sign({ userId: "admin", role: "SUPER_ADMIN" }, process.env.JWT_SECRET);
    for (const [method, path] of [
      ["GET", ""], ["GET", "/types"], ["GET", "/stats"],
      ["POST", ""], ["POST", "/types"], ["PUT", "/tier-id"],
      ["PATCH", "/tier-id/status"], ["DELETE", "/tier-id"],
    ]) {
      assert.equal((await fetch(`${url}${path}`, { method })).status, 401);
      assert.equal((await fetch(`${url}${path}`, {
        method, headers: { Authorization: `Bearer ${dealer}` },
      })).status, 403);
    }
    const result = await fetch(url, { headers: { Authorization: `Bearer ${admin}` } });
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).tiers, []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    LoyaltyTier.find = findTiers;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
