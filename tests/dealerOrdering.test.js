const test = require("node:test");
const assert = require("node:assert/strict");
const DealerCart = require("../models/dealer/DealerCart");
const DealerOrder = require("../models/dealer/DealerOrder");
const User = require("../models/superadmin/User");
const Scheme = require("../models/superadmin/schemeModel");
const { createDealerOrder, cancelDealerOrder } = require("../controllers/dealer/dealerOrderController");
const { getDealerSchemes } = require("../controllers/superadmin/schemeController");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("checkout rechecks stock and uses MRP when discount price is zero", async () => {
  const originals = {
    findCart: DealerCart.findOne,
    createOrder: DealerOrder.create,
    findOrder: DealerOrder.findById,
    findUser: User.findById,
  };
  const product = {
    _id: "product-1", productName: "Paint", sku: "P1",
    status: "ACTIVE", stockQuantity: 1, discountPrice: 0, mrp: 100, category: "Paint",
  };
  const cart = { items: [{ product, quantity: 2 }], async save() {} };
  const created = [];
  try {
    DealerCart.findOne = () => ({ populate: async () => cart });
    DealerOrder.create = async (order) => {
      created.push(order);
      return { ...order, _id: "order-1" };
    };
    DealerOrder.findById = () => ({ populate: async () => created[created.length - 1] });
    User.findById = async () => null;
    const req = { user: { userId: "dealer-1" } };

    const insufficient = response();
    await createDealerOrder(req, insufficient);
    assert.equal(insufficient.statusCode, 409);
    assert.equal(created.length, 0);

    product.stockQuantity = 2;
    const order = response();
    await createDealerOrder(req, order);
    assert.equal(order.statusCode, 201);
    assert.equal(created[0].totalAmount, 200);
    assert.equal(created[0].items[0].category, "Paint");

    product.discountPrice = 80;
    cart.items = [{ product, quantity: 2 }];
    const discounted = response();
    await createDealerOrder(req, discounted);
    assert.equal(discounted.statusCode, 201);
    assert.equal(created[1].totalAmount, 160);
  } finally {
    DealerCart.findOne = originals.findCart;
    DealerOrder.create = originals.createOrder;
    DealerOrder.findById = originals.findOrder;
    User.findById = originals.findUser;
  }
});

test("dealer cannot cancel a dispatched order or overwrite a concurrent status update", async () => {
  const findOne = DealerOrder.findOne;
  const findOneAndUpdate = DealerOrder.findOneAndUpdate;
  try {
    const req = { user: { userId: "dealer-1" }, params: { id: "order-1" } };
    DealerOrder.findOne = async () => ({ _id: "order-1", status: "Dispatched" });
    const dispatched = response();
    await cancelDealerOrder(req, dispatched);
    assert.equal(dispatched.statusCode, 400);

    DealerOrder.findOne = async () => ({ _id: "order-1", status: "Processing" });
    DealerOrder.findOneAndUpdate = (filter) => {
      assert.equal(filter.status, "Processing");
      return { populate: async () => null };
    };
    const changed = response();
    await cancelDealerOrder(req, changed);
    assert.equal(changed.statusCode, 409);
  } finally {
    DealerOrder.findOne = findOne;
    DealerOrder.findOneAndUpdate = findOneAndUpdate;
  }
});

test("dealer schemes use current dates and exclude painter-only and draft schemes", async () => {
  const find = Scheme.find;
  try {
    Scheme.find = (filter) => {
      assert.deepEqual(filter.applicableTo, { $in: ["DEALERS", "BOTH"] });
      assert.deepEqual(filter.status, { $ne: "DRAFT" });
      assert.ok(filter.startDate.$lte instanceof Date);
      assert.ok(filter.endDate.$gte instanceof Date);
      return { sort() { return this; }, lean: async () => [{ status: "UPCOMING" }] };
    };
    const res = response();
    await getDealerSchemes({}, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.schemes[0].status, "ACTIVE");
  } finally {
    Scheme.find = find;
  }
});
