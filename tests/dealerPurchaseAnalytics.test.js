const test = require("node:test");
const assert = require("node:assert/strict");
const DealerOrder = require("../models/dealer/DealerOrder");
const Product = require("../models/superadmin/Product");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const { getDealerPurchaseAnalytics } = require("../controllers/dealer/dealerPurchaseAnalyticsController");

test("analytics aggregates non-cancelled orders by month and category and only posted credits", async () => {
  const originals = { orders: DealerOrder.find, products: Product.find, rewards: RewardTransaction.find };
  const now = new Date();
  const current = new Date(now.getFullYear(), now.getMonth(), 10);
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 10);
  const orders = [
    { createdAt: current, totalAmount: 100, items: [{ product: "p1", category: "Paint", productName: "A", total: 100 }] },
    { createdAt: current, totalAmount: 20, items: [{ product: "p2", productName: "B", total: 20 }] },
    { createdAt: previous, totalAmount: 30, items: [{ product: "deleted", productName: "C", total: 30 }] },
  ];
  try {
    DealerOrder.find = (filter) => {
      assert.deepEqual(filter, { dealer: "dealer", status: { $ne: "Cancelled" } });
      return { sort: async () => orders };
    };
    Product.find = (filter) => {
      assert.deepEqual(filter._id.$in, ["p2", "deleted"]);
      return { select: () => ({ lean: async () => [{ _id: "p2", category: "Primer" }] }) };
    };
    RewardTransaction.find = (filter) => {
      assert.deepEqual(filter, { user: "dealer", userType: "DEALER" });
      return { sort: async () => [
        { rewardType: "POINTS", transactionType: "ADD", status: "COMPLETED", points: 15 },
        { rewardType: "POINTS", transactionType: "ADD", status: "PENDING", points: 90 },
        { rewardType: "POINTS", transactionType: "DEDUCT", status: "COMPLETED", points: 5 },
        { rewardType: "CASH", transactionType: "ADD", status: "RELEASED", cashAmount: 25 },
        { rewardType: "CASH", transactionType: "DEDUCT", status: "COMPLETED", cashAmount: 8 },
      ] };
    };
    const res = { status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await getDealerPurchaseAnalytics({ user: { userId: "dealer" } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.summary.totalPurchase, 150);
    assert.equal(res.body.summary.monthlyPurchase, 120);
    assert.equal(res.body.summary.rewardPointsEarned, 15);
    assert.equal(res.body.summary.cashbackEarned, 25);
    assert.deepEqual(res.body.categoryWisePurchase, [
      { category: "Paint", amount: 100 },
      { category: "Primer", amount: 20 },
      { category: "Uncategorized", amount: 30 },
    ]);
    assert.deepEqual(res.body.purchaseTrend.map((month) => month.amount), [30, 120]);
  } finally {
    DealerOrder.find = originals.orders;
    Product.find = originals.products;
    RewardTransaction.find = originals.rewards;
  }
});
