const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const FinanceTransaction = require("../models/superadmin/financeTransactionModel");
const routes = require("../routes/dealer/dealerPaymentOutstandingRoutes");

test("dealer outstanding uses unpaid receivables and excludes paid records and payables", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFind = FinanceTransaction.find;
  const dealerId = "507f1f77bcf86cd799439012";
  process.env.JWT_SECRET = "dealer-payment-test-secret";
  const transactions = [
    { type: "INVOICE", status: "OUTSTANDING", amount: 100 },
    { type: "INVOICE", status: "PAID", amount: 200 },
    { type: "OUTSTANDING", status: "OUTSTANDING", amount: 30 },
    { type: "OUTSTANDING", status: "PAID", amount: 40 },
    { type: "PENDING_PAYMENT", status: "PENDING", amount: 50 },
    { type: "PAYMENT_RECEIVED", status: "RECEIVED", amount: 25 },
    { type: "CREDIT_BALANCE", status: "CREDIT", amount: 10 },
  ];
  FinanceTransaction.find = (filter) => {
    assert.equal(filter.assignedTo, dealerId);
    return { sort: async () => transactions };
  };
  const app = express();
  app.use("/api/dealer/payment-outstanding", routes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/dealer/payment-outstanding`;
    const dealer = jwt.sign({ userId: dealerId, role: "DEALER" }, process.env.JWT_SECRET);
    const painter = jwt.sign({ userId: dealerId, role: "PAINTER" }, process.env.JWT_SECRET);
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${painter}` } })).status, 403);
    const result = await (await fetch(url, { headers: { Authorization: `Bearer ${dealer}` } })).json();
    assert.equal(result.summary.totalOutstanding, 130);
    assert.equal(result.summary.outstandingCount, 2);
    assert.deepEqual(result.outstanding.map((item) => item.amount), [100, 30]);
    assert.equal(result.summary.totalInvoiceAmount, 300);
    assert.equal(result.summary.totalPayments, 25);
    assert.equal(result.summary.totalCreditBalance, 10);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    FinanceTransaction.find = originalFind;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
