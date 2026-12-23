const test = require("node:test");
const assert = require("node:assert/strict");
const Order = require("../models/superadmin/Order");
const DealerOrder = require("../models/dealer/DealerOrder");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const User = require("../models/superadmin/User");
const orderAccess = require("../middleware/orderAccess");
const { requestOrderApproval, approveOrder, confirmOrder } = require("../controllers/superadmin/orderApprovalController");
const { updateOrder, updateOrderStatus, createOrder } = require("../controllers/superadmin/orderController");
const { updateExternalSalesOrderStatus } = require("../controllers/superadmin/externalSalesOrderController");
const express = require("express");
const jwt = require("jsonwebtoken");
const orderRoutes = require("../routes/superadmin/orderRoutes");

const id = "000000000000000000000001";
const actor = { id, role: "SUPER_ADMIN", canApprove: true };
const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const request = (source = "admin", actorValue = actor) => ({ params: { source, id }, orderActor: actorValue });

test("request, approve and confirm require correct sequence for each order source", async () => {
  for (const [source, Model, status] of [["admin", Order, "New"], ["dealer", DealerOrder, "Submitted"], ["executive", SalesOrder, "Submitted"]]) {
    const originals = { findById: Model.findById, update: Model.findOneAndUpdate };
    let order = { _id: id, __v: 0, status, approval: { state: "Not Requested" } };
    try {
      Model.findById = () => ({ lean: async () => structuredClone(order) });
      Model.findOneAndUpdate = async (filter, update) => {
        assert.equal(filter.__v, order.__v);
        assert.equal(filter.status, order.status);
        if (update.$set.approval) order.approval = update.$set.approval;
        if (update.$set["approval.state"]) {
          order.approval.state = update.$set["approval.state"];
          order.approval.approvedBy = update.$set["approval.approvedBy"];
        }
        if (update.$set.status) order.status = update.$set.status;
        order.__v++;
        return order;
      };
      let res = response();
      await confirmOrder(request(source), res);
      assert.equal(res.statusCode, 409);
      res = response();
      await requestOrderApproval(request(source), res);
      assert.equal(order.approval.state, "Pending");
      res = response();
      await approveOrder(request(source, { id, role: "MANAGER", canApprove: false }), res);
      assert.equal(res.statusCode, 403);
      res = response();
      await approveOrder(request(source), res);
      assert.equal(order.approval.state, "Approved");
      res = response();
      await confirmOrder(request(source), res);
      assert.equal(order.status, "Approved");
      res = response();
      await confirmOrder(request(source), res);
      assert.equal(res.statusCode, 409);
    } finally {
      Model.findById = originals.findById;
      Model.findOneAndUpdate = originals.update;
    }
  }
});

test("stale approval updates fail and legacy completed orders remain unchanged", async () => {
  const originals = { findById: Order.findById, update: Order.findOneAndUpdate };
  try {
    Order.findById = () => ({ lean: async () => ({ _id: id, __v: 4, status: "New" }) });
    Order.findOneAndUpdate = async () => null;
    let res = response();
    await requestOrderApproval(request(), res);
    assert.equal(res.statusCode, 409);
    Order.findById = () => ({ lean: async () => ({ _id: id, status: "Dispatched" }) });
    res = response();
    await requestOrderApproval(request(), res);
    assert.equal(res.statusCode, 409);
  } finally {
    Order.findById = originals.findById;
    Order.findOneAndUpdate = originals.update;
  }
});

test("direct status or approval field changes cannot bypass confirmation", async () => {
  const originals = { findById: Order.findById, findOne: Order.findOne };
  try {
    Order.findById = () => ({ lean: async () => ({ _id: id, __v: 0, status: "New", items: [] }) });
    Order.findOne = () => ({
      lean: async () => ({ _id: id, __v: 0, status: "New", items: [] }),
    });
    let res = response();
    await createOrder({ body: { status: "Approved" } }, res);
    assert.equal(res.statusCode, 400);
    res = response();
    await updateOrder({ params: { id }, body: { approval: { state: "Approved" } } }, res);
    assert.equal(res.statusCode, 400);
    res = response();
    await updateOrder({ params: { id }, body: { status: "Approved" } }, res);
    assert.equal(res.statusCode, 400);
    res = response();
    await updateOrderStatus({ params: { id }, body: { status: "Approved" } }, res);
    assert.equal(res.statusCode, 409);
    res = response();
    await updateOrderStatus({ params: { id }, body: { status: "Processing" } }, res);
    assert.equal(res.statusCode, 409);
  } finally {
    Order.findById = originals.findById;
    Order.findOne = originals.findOne;
  }
});

test("material changes invalidate approval before dispatch and are refused after dispatch", async () => {
  const originals = {
    findById: Order.findById,
    findOne: Order.findOne,
    update: Order.findOneAndUpdate,
  };
  let state = { _id: id, __v: 3, status: "Processing", dealer: id, items: [], approval: { state: "Approved" } };
  let change;
  try {
    Order.findById = () => ({ lean: async () => state });
    Order.findOne = () => ({ lean: async () => state });
    Order.findOneAndUpdate = async (_filter, update) => { change = update.$set; return state; };
    let res = response();
    await updateOrder({ params: { id }, body: { quotationTerms: { notes: "Changed" } } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(change.status, "New");
    assert.equal(change.approval.state, "Not Requested");
    state = { ...state, status: "Dispatched" };
    res = response();
    await updateOrder({ params: { id }, body: { quotationTerms: { notes: "Changed" } } }, res);
    assert.equal(res.statusCode, 409);
  } finally {
    Order.findById = originals.findById;
    Order.findOne = originals.findOne;
    Order.findOneAndUpdate = originals.update;
  }
});

test("external status endpoint cannot directly approve a submitted order", async () => {
  const original = DealerOrder.findById;
  try {
    DealerOrder.findById = async () => ({ _id: id, status: "Submitted", __v: 0 });
    const res = response();
    await updateExternalSalesOrderStatus({ params: { source: "dealer", id }, body: { status: "Approved" } }, res);
    assert.equal(res.statusCode, 400);
  } finally {
    DealerOrder.findById = original;
  }
});

test("order access checks current account and explicit permission", async () => {
  const original = User.findById;
  try {
    let user = { _id: id, role: "MANAGER", status: "ACTIVE", permissions: [] };
    User.findById = () => ({ select: async () => user });
    const req = { user: { userId: id, role: "MANAGER" } };
    let next = false;
    let res = response();
    await orderAccess(req, res, () => { next = true; });
    assert.equal(res.statusCode, 403);
    user = { ...user, permissions: ["Order Management"] };
    res = response();
    await orderAccess(req, res, () => { next = true; });
    assert.equal(next, true);
    assert.equal(req.orderActor.canApprove, false);
    user = { ...user, status: "BLOCKED" };
    res = response();
    await orderAccess(req, res, () => {});
    assert.equal(res.statusCode, 403);
  } finally {
    User.findById = original;
  }
});

test("order endpoints reject anonymous callers and non-approvers", async () => {
  const original = User.findById;
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-order-approval-secret";
  User.findById = () => ({ select: async () => ({ _id: id, role: "MANAGER", status: "ACTIVE", permissions: ["Order Management"] }) });
  const app = express();
  app.use(express.json(), orderRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const anonymous = await fetch(`${base}/`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(anonymous.status, 401);
    const token = jwt.sign({ userId: id, role: "MANAGER" }, process.env.JWT_SECRET);
    const forbidden = await fetch(`${base}/admin/${id}/approve`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    assert.equal(forbidden.status, 403);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    User.findById = original;
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
