const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Order = require("../models/superadmin/Order");

for (const orderType of ["Dealer Order", "Project Order", "Retail Order", "Shop Order"]) {
  test(`${orderType} is accepted for an order`, async () => {
    const order = new Order({
      orderNumber: "ORD-TEST",
      dealer: new mongoose.Types.ObjectId(),
      orderType,
      items: [{ product: new mongoose.Types.ObjectId(), quantity: 1, price: 10, total: 10 }],
      totalAmount: 10,
    });
    await order.validate();
  });
}
