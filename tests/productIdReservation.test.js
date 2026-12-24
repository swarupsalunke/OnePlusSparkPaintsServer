const test = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../models/superadmin/Product");
const Counter = require("../models/superadmin/BusinessIdCounter");
const Reservation = require("../models/superadmin/BusinessIdReservation");
const {
  reserveProductId,
  reserveProductBarcode,
  createProduct,
  updateProduct,
} = require("../controllers/superadmin/productController");

const response = () => ({
  set() { return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("product SKU is reserved by the backend and cannot be changed on edit", async (t) => {
  let sequence = 0;
  const reservations = new Map();
  t.mock.method(Product, "find", () => ({ select: () => ({ lean: async () => [{ sku: "PRD007" }] }) }));
  t.mock.method(Counter, "updateOne", async (_filter, update) => { sequence = Math.max(sequence, update.$max.sequence); });
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ sequence: ++sequence }));
  t.mock.method(Reservation, "create", async (record) => { reservations.set(record._id, record); });
  t.mock.method(Reservation, "findOneAndUpdate", async (filter) => {
    const record = reservations.get(filter._id);
    if (!record || record.claimed) return null;
    record.claimed = true;
    return record;
  });
  t.mock.method(Product, "create", async (product) => product);
  let barcodeLookups = 0;
  t.mock.method(Product, "exists", async () =>
    ++barcodeLookups === 1 ? { _id: "existing-product" } : null
  );
  t.mock.method(Reservation, "exists", async () => null);
  const reserved = response();
  await reserveProductId({}, reserved);
  const reservedBarcode = response();
  await reserveProductBarcode({}, reservedBarcode);
  const body = {
    productName: "Paint", sku: "MANUAL", category: "Paint", group: "Paints",
    barcode: reservedBarcode.body.barcode,
    barcodeReservationToken: reservedBarcode.body.reservationToken,
    packingSize: "1", mrp: 100, baseType: "White",
    reservationToken: reserved.body.reservationToken,
  };
  const saved = response();
  await createProduct({ body }, saved);
  assert.equal(saved.body.product.sku, "PRD008");
  assert.equal(saved.body.product.baseType, "White");
  assert.equal(saved.body.product.brand, "");
  assert.equal(saved.body.product.company, "");
  assert.match(saved.body.product.barcode, /^[A-Z][0-9]-[A-Z][0-9]-[A-Z][0-9]$/);
  assert.equal(barcodeLookups, 2);
  assert.equal(saved.body.product.packingSize, "1 LTR");
  const replay = response();
  await createProduct({ body }, replay);
  assert.equal(replay.statusCode, 409);

  const manualReservation = response();
  await reserveProductId({}, manualReservation);
  const legacyBarcode = "8901234567890";
  const manualBarcodeProduct = response();
  await createProduct({
    body: {
      ...body,
      barcode: legacyBarcode,
      barcodeReservationToken: undefined,
      reservationToken: manualReservation.body.reservationToken,
    },
  }, manualBarcodeProduct);
  assert.equal(manualBarcodeProduct.body.product.barcode, legacyBarcode);
  assert.equal(barcodeLookups, 2);

  let update;
  t.mock.method(Product, "findByIdAndUpdate", async (_id, data) => {
    update = data;
    return { sku: "EXISTING-SKU", ...data };
  });
  const edited = response();
  await updateProduct({
    params: { id: "product" },
    body: { sku: "OTHER", productName: "Updated", packingSize: "2.00" },
  }, edited);
  assert.equal(edited.body.product.sku, "EXISTING-SKU");
  assert.equal(edited.body.product.packingSize, "2 LTR");
  assert.equal(Object.hasOwn(update, "sku"), false);
});

test("product packing size accepts positive numeric litres only", async () => {
  const invalidCreate = response();
  await createProduct({
    body: {
      productName: "Paint",
      category: "Paint",
      group: "Paints",
      company: "Brand",
      packingSize: "1 LTR",
      mrp: 100,
    },
  }, invalidCreate);
  assert.equal(invalidCreate.statusCode, 400);
  assert.match(invalidCreate.body.message, /positive number only/i);

  const invalidUpdate = response();
  await updateProduct({
    params: { id: "product" },
    body: { packingSize: "primer size1" },
  }, invalidUpdate);
  assert.equal(invalidUpdate.statusCode, 400);
  assert.match(invalidUpdate.body.message, /positive number only/i);
});
