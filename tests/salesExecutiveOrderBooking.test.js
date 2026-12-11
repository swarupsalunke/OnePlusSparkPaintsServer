const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const Product = require("../models/superadmin/Product");
const Lead = require("../models/salesExecutive/SalesExecutiveLead");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const Collection = require("../models/salesExecutive/Collection");
const {
  getOrderDealers,
  createSalesOrder,
  updateSalesOrderStatus,
} = require("../controllers/salesExecutive/salesOrderController");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("orders with unrejected payment entries cannot be cancelled", async () => {
  const findOrder = SalesOrder.findOne;
  const updateOrder = SalesOrder.findOneAndUpdate;
  const exists = Collection.exists;
  function idForOrder() { return new mongoose.Types.ObjectId(); }
  const order = { _id: idForOrder(), status: "Submitted", trackingHistory: [], async save() {} };
  try {
    SalesOrder.findOne = async () => order;
    Collection.exists = async (filter) => {
      assert.equal(filter.salesOrder, order._id);
      assert.deepEqual(filter.status, { $ne: "Rejected" });
      return { _id: idForOrder() };
    };
    const res = response();
    await updateSalesOrderStatus({
      user: { userId: idForOrder() }, params: { id: order._id }, body: { status: "Cancelled" },
    }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(order.status, "Submitted");
    Collection.exists = async () => null;
    SalesOrder.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.status, "Submitted");
      order.status = update.$set.status;
      return order;
    };
    const allowed = response();
    await updateSalesOrderStatus({
      user: { userId: idForOrder() }, params: { id: order._id }, body: { status: "Cancelled" },
    }, allowed);
    assert.equal(allowed.statusCode, 200);
    assert.equal(order.status, "Cancelled");
    order.status = "Submitted";
    SalesOrder.findOneAndUpdate = async () => null;
    const changed = response();
    await updateSalesOrderStatus({
      user: { userId: idForOrder() }, params: { id: order._id }, body: { status: "Cancelled" },
    }, changed);
    assert.equal(changed.statusCode, 409);
  } finally {
    SalesOrder.findOne = findOrder;
    SalesOrder.findOneAndUpdate = updateOrder;
    Collection.exists = exists;
  }
});

test("order dealer list includes only active dealer accounts", async () => {
  const original = User.find;
  try {
    User.find = (filter) => {
      assert.deepEqual(filter, { role: "DEALER", status: "ACTIVE" });
      return {
        select(fields) {
          assert.equal(fields, "name userId mobile");
          return { sort: async () => [{ name: "Dealer" }] };
        },
      };
    };
    const res = response();
    await getOrderDealers({}, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.dealers.length, 1);
  } finally {
    User.find = original;
  }
});

test("order creation validates dealer, pricing, quantities, discount, stock and duplicate products", async () => {
  const originals = {
    user: User.findById, lead: Lead.findOne, products: Product.find,
    create: SalesOrder.create, order: SalesOrder.findById,
  };
  const id = () => new mongoose.Types.ObjectId();
  const dealerId = id(), leadId = id(), productId = id(), executiveId = id();
  const product = { _id: productId, productName: "Paint", mrp: 100, discountPrice: 0, stockQuantity: 2 };
  let dealer = { role: "DEALER", status: "ACTIVE" };
  const created = [];
  try {
    User.findById = async () => dealer;
    Lead.findOne = async (filter) => {
      assert.equal(String(filter.assignedTo), String(executiveId));
      return { _id: leadId, assignedTo: executiveId };
    };
    Product.find = async () => [product];
    SalesOrder.create = async (value) => {
      created.push(value);
      return { ...value, _id: id() };
    };
    SalesOrder.findById = () => {
      const query = { populate: () => query, then: (resolve) => resolve(created.at(-1)) };
      return query;
    };
    const req = {
      user: { userId: executiveId },
      body: { dealer: dealerId, lead: leadId, status: "Draft", items: [{ product: productId, quantity: 2, discount: 10, expectedUnitPrice: 100 }] },
    };
    const run = async () => {
      const res = response();
      await createSalesOrder(req, res);
      return res;
    };

    assert.equal((await run()).statusCode, 201);
    assert.equal(created[0].items[0].unitPrice, 100);
    assert.equal(created[0].totalAmount, 190);
    product.discountPrice = 80;
    assert.equal((await run()).statusCode, 409);
    req.body.items[0].expectedUnitPrice = 80;
    assert.equal((await run()).statusCode, 201);
    assert.equal(created[1].totalAmount, 150);

    dealer = { role: "PAINTER", status: "ACTIVE" };
    assert.match((await run()).body.message, /active dealer/i);
    dealer = { role: "DEALER", status: "INACTIVE" };
    assert.equal((await run()).statusCode, 400);
    dealer = { role: "DEALER", status: "ACTIVE" };
    Lead.findOne = async () => null;
    assert.equal((await run()).statusCode, 404);
    Lead.findOne = async () => ({ _id: leadId, assignedTo: executiveId });
    req.body.items[0].quantity = 1.5;
    assert.match((await run()).body.message, /quantity/i);
    req.body.items[0].quantity = 3;
    assert.match((await run()).body.message, /stock/i);
    req.body.items[0].quantity = 1;
    req.body.items[0].discount = 81;
    assert.match((await run()).body.message, /discount/i);
    req.body.items[0].discount = 0;
    req.body.items.push({ ...req.body.items[0] });
    assert.match((await run()).body.message, /only appear once/i);
    assert.equal(created.length, 2);
  } finally {
    User.findById = originals.user;
    Lead.findOne = originals.lead;
    Product.find = originals.products;
    SalesOrder.create = originals.create;
    SalesOrder.findById = originals.order;
  }
});

test("draft submission rechecks current price and aggregate stock", async () => {
  const originals = { user: User.findById, products: Product.find, order: SalesOrder.findOne, update: SalesOrder.findOneAndUpdate };
  const productId = new mongoose.Types.ObjectId();
  const product = { _id: productId, mrp: 100, discountPrice: 0, stockQuantity: 2 };
  let saves = 0;
  const order = {
    _id: new mongoose.Types.ObjectId(), dealer: new mongoose.Types.ObjectId(),
    status: "Draft", items: [{ product: productId, quantity: 2, unitPrice: 100 }],
    trackingHistory: [], async save() { saves += 1; },
  };
  try {
    User.findById = async () => ({ role: "DEALER", status: "ACTIVE" });
    Product.find = async () => [product];
    SalesOrder.findOne = async () => order;
    SalesOrder.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.status, "Draft");
      order.status = update.$set.status;
      saves += 1;
      return order;
    };
    const req = { user: { userId: new mongoose.Types.ObjectId() }, params: { id: order._id }, body: { status: "Submitted" } };
    const run = async () => {
      const res = response();
      await updateSalesOrderStatus(req, res);
      return res;
    };
    product.stockQuantity = 1;
    assert.equal((await run()).statusCode, 409);
    product.stockQuantity = 3;
    product.discountPrice = 80;
    assert.equal((await run()).statusCode, 409);
    product.discountPrice = 0;
    order.items.push({ product: productId, quantity: 2, unitPrice: 100 });
    assert.equal((await run()).statusCode, 409);
    order.items.pop();
    assert.equal((await run()).statusCode, 200);
    assert.equal(saves, 1);
    assert.equal(order.status, "Submitted");
  } finally {
    User.findById = originals.user;
    Product.find = originals.products;
    SalesOrder.findOne = originals.order;
    SalesOrder.findOneAndUpdate = originals.update;
  }
});
