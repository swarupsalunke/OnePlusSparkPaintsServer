const test = require("node:test");
const assert = require("node:assert/strict");
const { groupRows } = require("../controllers/superadmin/orderImportController");
const { quantityMicros } = require("../controllers/superadmin/purchaseOrderController");

const row = {
  orderKey: "A",
  dealerId: "000000000000000000000001",
  salesExecutiveId: "000000000000000000000002",
  productId: "000000000000000000000003",
  orderType: "Dealer Order",
  quantity: "2",
  unitPrice: "12.5",
};

test("import groups item rows and computes the order total", () => {
  const orders = groupRows([row, { ...row, productId: "000000000000000000000004", quantity: "3" }]);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].items.length, 2);
  assert.equal(orders[0].totalAmount, 62.5);
});

test("import rejects conflicting order data, repeated items and invalid quantities", () => {
  assert.throws(() => groupRows([row, { ...row, orderType: "Retail Order" }]), /inconsistent/);
  assert.throws(() => groupRows([row, row]), /duplicate product/);
  assert.throws(() => groupRows([{ ...row, quantity: "1.5" }]), /Invalid/);
  assert.throws(() => groupRows([{ ...row, unitPrice: "" }]), /Invalid/);
});

test("purchase quantities are positive and limited to six decimal places", () => {
  assert.equal(quantityMicros("0.3"), 300000);
  assert.equal(quantityMicros("0.000001"), 1);
  assert.equal(quantityMicros("0.0000001"), null);
  assert.equal(quantityMicros("0"), null);
  assert.equal(quantityMicros("Infinity"), null);
});
