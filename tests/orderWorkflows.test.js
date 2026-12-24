const test = require("node:test");
const assert = require("node:assert/strict");
const { groupRows } = require("../controllers/superadmin/orderImportController");
const { quantityMicros } = require("../controllers/superadmin/purchaseOrderController");
const { calculateOrderItems } = require("../utils/orderPricing");
const { createOrder, updateOrder } = require("../controllers/superadmin/orderController");
const { createProduct, updateProduct } = require("../controllers/superadmin/productController");
const Order = require("../models/superadmin/Order");
const Product = require("../models/superadmin/Product");
const BusinessIdReservation = require("../models/superadmin/BusinessIdReservation");
const BusinessIdCounter = require("../models/superadmin/BusinessIdCounter");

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
  assert.throws(() => groupRows([{ ...row, unitPrice: "-1" }]), /Invalid/);
});

test("optional order rates preserve the distinction between unpriced and zero", async () => {
  const mixed = calculateOrderItems([
    { product: row.productId, quantity: 2, price: "0" },
    { product: "000000000000000000000004", quantity: 3, price: "" },
  ]);
  assert.equal(mixed.items[0].total, 0);
  assert.equal(mixed.items[1].price, null);
  assert.equal(mixed.items[1].total, null);
  assert.equal(mixed.totalAmount, null);
  assert.equal(calculateOrderItems([{ product: row.productId, quantity: 2, price: 12.5 }]).totalAmount, 25);
  assert.throws(() => calculateOrderItems([{ product: row.productId, quantity: 1, price: -1 }]), /Invalid/);
  assert.throws(() => calculateOrderItems([{ product: row.productId, quantity: 1, price: Infinity }]), /Invalid/);

  const imported = groupRows([{ ...row, unitPrice: "" }])[0];
  assert.equal(imported.items[0].price, null);
  assert.equal(imported.totalAmount, null);
  const order = new Order({
    orderNumber: "ORD-UNPRICED",
    dealer: row.dealerId,
    orderType: row.orderType,
    ...mixed,
  });
  await order.validate();
});

test("order create and update calculate amounts and require existing product SKUs", async () => {
  const originals = { findOne: Order.findOne, findById: Order.findById, create: Order.create, update: Order.findOneAndUpdate, countProducts: Product.countDocuments };
  const response = () => ({
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const payload = {
    dealer: row.dealerId,
    orderType: row.orderType,
    items: [{ product: row.productId, quantity: 2, price: null, total: 999 }],
    totalAmount: 999,
  };
  let saved;
  try {
    Order.findOne = (filter) => filter.orderNumber
      ? { sort: async () => null }
      : {
        lean: async () => ({
          _id: "order",
          __v: 0,
          status: "New",
          items: payload.items,
          dealer: payload.dealer,
          orderType: payload.orderType,
        }),
      };
    Order.create = async (value) => { saved = value; return value; };
    Order.findById = () => ({ lean: async () => ({ _id: "order", __v: 0, status: "New", items: payload.items, dealer: payload.dealer, orderType: payload.orderType }) });
    Order.findOneAndUpdate = async (_filter, value) => { saved = value.$set; return saved; };
    Product.countDocuments = async ({ _id }) => _id.$in.length;
    const created = response();
    await createOrder({ body: payload }, created);
    assert.equal(created.statusCode, 201);
    assert.equal(saved.items[0].total, null);
    assert.equal(saved.totalAmount, null);

    const updated = response();
    await updateOrder({ params: { id: "order" }, body: { ...payload, items: [{ ...payload.items[0], price: 4 }] } }, updated);
    assert.equal(updated.statusCode, 200);
    assert.equal(saved.totalAmount, 8);

    const invalid = response();
    await updateOrder({ params: { id: "order" }, body: { totalAmount: 100 } }, invalid);
    assert.equal(invalid.statusCode, 400);

    Product.countDocuments = async () => 0;
    const missingProduct = response();
    await createOrder({ body: payload }, missingProduct);
    assert.equal(missingProduct.statusCode, 400);
    const missingProductUpdate = response();
    await updateOrder({ params: { id: "order" }, body: payload }, missingProductUpdate);
    assert.equal(missingProductUpdate.statusCode, 400);
  } finally {
    Order.findOne = originals.findOne;
    Order.create = originals.create;
    Order.findById = originals.findById;
    Order.findOneAndUpdate = originals.update;
    Product.countDocuments = originals.countProducts;
  }
});

test("product master stores configured variants and leaves legacy bases unspecified", async () => {
  const fields = {
    productName: "Classic",
    sku: "CLASSIC-1-WHITE",
    category: "Emulsion",
    brand: "Brand",
    packingSize: "1 L",
    mrp: 100,
  };
  const variant = new Product({ ...fields, variantFamily: "Classic", baseType: "White" });
  await variant.validate();
  assert.equal(variant.variantFamily, "Classic");
  assert.equal(variant.baseType, "White");
  const legacy = new Product(fields);
  await legacy.validate();
  assert.equal(legacy.baseType, "");
  const invalid = new Product({ ...fields, baseType: "Unsupported" });
  await assert.rejects(invalid.validate(), /baseType/);
});

test("product master create and update preserve variant configuration", async (t) => {
  const originals = { findOne: Product.findOne, create: Product.create, update: Product.findByIdAndUpdate };
  const response = () => ({
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  let saved;
  try {
    t.mock.method(BusinessIdReservation, "findOneAndUpdate", async () => ({ value: "PRD001" }));
    let barcodeSequence = 0;
    t.mock.method(BusinessIdCounter, "findOneAndUpdate", async () => ({
      sequence: ++barcodeSequence,
    }));
    t.mock.method(Product, "exists", async () => null);
    t.mock.method(BusinessIdReservation, "exists", async () => null);
    Product.findOne = async () => null;
    Product.create = async (value) => { saved = value; return value; };
    Product.findByIdAndUpdate = async (_id, value) => { saved = value; return value; };
    const body = {
      productName: "Classic", sku: "CLASSIC", category: "Emulsion", group: "Paints",
      company: "Brand", packingSize: "1", mrp: 100, variantFamily: "Classic", baseType: "White",
      reservationToken: "a".repeat(64),
    };
    const created = response();
    await createProduct({ body }, created);
    assert.equal(created.statusCode, 201);
    assert.equal(saved.variantFamily, "Classic");
    assert.equal(saved.baseType, "White");
    assert.match(saved.barcode, /^[A-Z][0-9]-[A-Z][0-9]-[A-Z][0-9]$/);
    assert.equal(saved.packingSize, "1 LTR");
    const updated = response();
    await updateProduct({ params: { id: "product" }, body: { variantFamily: "Classic", baseType: "Dark" } }, updated);
    assert.equal(updated.statusCode, 200);
    assert.equal(saved.baseType, "Dark");
    const invalid = response();
    await updateProduct({ params: { id: "product" }, body: { baseType: "Invalid" } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally {
    Product.findOne = originals.findOne;
    Product.create = originals.create;
    Product.findByIdAndUpdate = originals.update;
  }
});

test("purchase quantities are positive and limited to six decimal places", () => {
  assert.equal(quantityMicros("0.3"), 300000);
  assert.equal(quantityMicros("0.000001"), 1);
  assert.equal(quantityMicros("0.0000001"), null);
  assert.equal(quantityMicros("0"), null);
  assert.equal(quantityMicros("Infinity"), null);
});
