const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Collection = require("../models/salesExecutive/Collection");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const User = require("../models/superadmin/User");
const routes = require("../routes/salesExecutive/collectionRoutes");
const {
  getOutstandingInvoices, createCollection, updateCollectionVerification,
} = require("../controllers/salesExecutive/collectionController");

const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
const id = () => new mongoose.Types.ObjectId();

test("outstanding invoices use only verified payments and avoid fractional paise balances", async () => {
  const originalOrders = SalesOrder.find;
  const originalPayments = Collection.find;
  const executive = id(), first = id(), second = id();
  try {
    SalesOrder.find = (filter) => {
      assert.equal(filter.salesExecutive, executive);
      assert.deepEqual(filter.status, { $nin: ["Draft", "Cancelled"] });
      return { populate() { return this; }, sort: async () => [
        { _id: first, totalAmount: 0.3, orderId: "PAID" },
        { _id: second, totalAmount: 1, orderId: "OPEN" },
      ] };
    };
    Collection.find = async (filter) => {
      assert.equal(filter.status, "Verified");
      assert.equal(filter.salesOrder.$in.length, 2);
      return [
        { salesOrder: first, paymentAmount: 0.1 },
        { salesOrder: first, paymentAmount: 0.2 },
        { salesOrder: second, paymentAmount: 0.1 },
      ];
    };
    const res = response();
    await getOutstandingInvoices({ user: { userId: executive } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.invoices[0].orderId, "OPEN");
    assert.equal(res.body.invoices[0].outstandingAmount, 0.9);
    assert.equal(res.body.invoices[0].collectionStatus, "Partially Collected");
  } finally {
    SalesOrder.find = originalOrders;
    Collection.find = originalPayments;
  }
});

test("payment entry validates ownership, amount and required payment evidence", async () => {
  const originals = { order: SalesOrder.findOne, find: Collection.find, create: Collection.create, user: User.findById };
  const executive = id(), orderId = id(), dealer = id();
  const order = { _id: orderId, dealer, totalAmount: 0.3 };
  let created;
  try {
    SalesOrder.findOne = async (filter) => {
      assert.equal(filter.salesExecutive, executive);
      return order;
    };
    Collection.find = async () => [{ paymentAmount: 0.1 }];
    Collection.create = async (value) => { created = value; return { ...value, _id: id() }; };
    User.findById = async () => null;
    const req = { user: { userId: executive }, body: {
      salesOrder: orderId, paymentAmount: "0.2", paymentMethod: "Cash",
    }, files: {} };
    const run = async () => { const res = response(); await createCollection(req, res); return res; };
    assert.equal((await run()).code, 201);
    assert.equal(created.paymentAmount, 0.2);
    assert.equal(created.status, "Pending");
    req.body.paymentAmount = "0.201";
    assert.equal((await run()).code, 400);
    req.body.paymentAmount = "0.21";
    assert.match((await run()).body.message, /exceeds outstanding/);
    req.body.paymentAmount = "0.1";
    req.body.paymentMethod = "Cheque";
    assert.match((await run()).body.message, /Cheque image/);
    req.body.paymentMethod = "UPI";
    assert.match((await run()).body.message, /screenshot/);
    req.files.paymentScreenshot = [{ path: "https://example.test/payment.png" }];
    assert.equal((await run()).code, 201);
    assert.equal(created.paymentScreenshotUrl, "https://example.test/payment.png");
    SalesOrder.findOne = async () => null;
    assert.equal((await run()).code, 404);
  } finally {
    SalesOrder.findOne = originals.order;
    Collection.find = originals.find;
    Collection.create = originals.create;
    User.findById = originals.user;
  }
});

test("verification compares payments in paise and rejects overpayment or concurrent review", async () => {
  const originals = { find: Collection.find, byId: Collection.findById, update: Collection.findOneAndUpdate, order: SalesOrder.findById };
  const collection = { _id: id(), salesOrder: id(), paymentAmount: 0.2, status: "Pending", async save() {} };
  try {
    Collection.findById = async () => collection;
    SalesOrder.findById = async () => ({ totalAmount: 0.3, status: "Submitted" });
    Collection.find = async () => [{ paymentAmount: 0.1 }];
    Collection.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.status, "Pending");
      Object.assign(collection, update.$set);
      return collection;
    };
    const req = { user: { userId: id() }, params: { id: String(collection._id) }, body: { status: "Verified" } };
    const res = response();
    await updateCollectionVerification(req, res);
    assert.equal(res.code, 200);
    assert.equal(collection.status, "Verified");
    collection.status = "Pending";
    collection.paymentAmount = 0.21;
    const excessive = response();
    await updateCollectionVerification(req, excessive);
    assert.equal(excessive.code, 400);
    collection.paymentAmount = 0.2;
    Collection.findOneAndUpdate = async () => null;
    const changed = response();
    await updateCollectionVerification(req, changed);
    assert.equal(changed.code, 409);
  } finally {
    Collection.find = originals.find;
    Collection.findById = originals.byId;
    Collection.findOneAndUpdate = originals.update;
    SalesOrder.findById = originals.order;
  }
});

test("collection routes require executive access and reject invalid evidence types", async () => {
  const secret = process.env.JWT_SECRET;
  let server;
  try {
    process.env.JWT_SECRET = "collection-test-secret";
    const app = express();
    app.use("/collections", routes);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const url = `http://127.0.0.1:${server.address().port}/collections`;
    assert.equal((await fetch(url)).status, 401);
    const dealerToken = jwt.sign({ userId: String(id()), role: "DEALER" }, process.env.JWT_SECRET);
    assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${dealerToken}` } })).status, 403);
    const token = jwt.sign({ userId: String(id()), role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    const data = new FormData();
    data.append("chequeImage", new Blob(["pdf"], { type: "application/pdf" }), "cheque.pdf");
    const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: data });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /payment evidence/);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  }
});
