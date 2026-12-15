const test = require("node:test");
const assert = require("node:assert/strict");
const Batch = require("../models/superadmin/ManufacturingBatch");
const Price = require("../models/superadmin/Price");
const Product = require("../models/superadmin/Product");
const Counter = require("../models/superadmin/BusinessIdCounter");
const Reservation = require("../models/superadmin/BusinessIdReservation");
const { reserveBatchId, createBatch, updateBatch } = require("../controllers/superadmin/manufacturingBatchController");
const { reservePriceId, createPrice, updatePrice, bulkCreatePrices } = require("../controllers/superadmin/priceController");

const response = () => ({
  set() { return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const setup = (t, model, records) => {
  let sequence = 0;
  const reservations = new Map();
  t.mock.method(model, "find", () => ({ select: () => ({ lean: async () => records }) }));
  t.mock.method(Counter, "updateOne", async (_filter, update) => { sequence = Math.max(sequence, update.$max.sequence); });
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ sequence: ++sequence }));
  t.mock.method(Reservation, "create", async (record) => { reservations.set(record._id, record); });
  t.mock.method(Reservation, "findOneAndUpdate", async (filter) => {
    const record = reservations.get(filter._id);
    if (!record || record.namespace !== filter.namespace || record.claimed) return null;
    record.claimed = true;
    return record;
  });
};

const priceData = {
  listName: "Dealer price", company: "Company", revisionReason: "New list",
  priceType: "DEALER", priceListType: ["DEALER"], effectiveDate: "2026-01-01",
  productName: "Paint", sku: "SKU1", category: "Paint", brand: "Brand",
  packingSize: "1L", basePrice: 100,
};

test("batch creation persists its reserved number instead of a supplied number", async (t) => {
  setup(t, Batch, [{ batchNumber: "BAT009" }]);
  t.mock.method(Product, "findById", async () => ({}));
  let created;
  t.mock.method(Batch, "create", async (batch) => { created = { ...batch, _id: "batch" }; return created; });
  t.mock.method(Batch, "findById", () => ({ populate: () => ({ populate: async () => created }) }));
  const reserved = response();
  await reserveBatchId({}, reserved);
  const body = {
    batchNumber: "MANUAL", reservationToken: reserved.body.reservationToken,
    batchDate: "2026-01-01", batchName: "Batch", product: "product",
    plantUnit: "Plant", supervisor: "user", batchQuantity: 1, batchSize: "20kg", numberOfOperators: 1,
  };
  const saved = response();
  await createBatch({ body }, saved);
  assert.equal(saved.body.batch.batchNumber, "BAT010");
  const replay = response();
  await createBatch({ body }, replay);
  assert.equal(replay.statusCode, 409);
});

test("batch edits preserve old batch numbers", async (t) => {
  const batch = { _id: "batch", batchNumber: "OLD-BATCH", status: "PLANNED", save: async () => {} };
  let calls = 0;
  t.mock.method(Batch, "findById", () => ++calls === 1
    ? Promise.resolve(batch)
    : { populate: () => ({ populate: async () => batch }) });
  const res = response();
  await updateBatch({ params: { id: "batch" }, body: { batchNumber: "NEW", batchName: "Changed" } }, res);
  assert.equal(res.body.batch.batchNumber, "OLD-BATCH");
});

test("price creation, bulk import and edits use generated or existing codes", async (t) => {
  setup(t, Price, [{ listCode: "PL009" }]);
  t.mock.method(Price, "create", async (price) => price);
  let bulk;
  t.mock.method(Price, "insertMany", async (prices) => { bulk = prices; return prices; });
  const reserved = response();
  await reservePriceId({}, reserved);
  const saved = response();
  await createPrice({ body: { ...priceData, listCode: "MANUAL", reservationToken: reserved.body.reservationToken } }, saved);
  assert.equal(saved.body.price.listCode, "PL010");

  const imported = response();
  await bulkCreatePrices({ body: { prices: [{ ...priceData, listCode: "EXTERNAL" }, priceData] } }, imported);
  assert.deepEqual(bulk.map((price) => price.listCode), ["PL011", "PL012"]);

  const existing = { listCode: "OLD-CODE", approvalStatus: "DRAFT", save: async () => {} };
  t.mock.method(Price, "findById", async () => existing);
  const edited = response();
  await updatePrice({ params: { id: "price" }, body: { ...priceData, listCode: "OTHER" } }, edited);
  assert.equal(edited.body.price.listCode, "OLD-CODE");
});
