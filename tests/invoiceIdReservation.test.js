const test = require("node:test");
const assert = require("node:assert/strict");
const FinanceTransaction = require("../models/superadmin/financeTransactionModel");
const Counter = require("../models/superadmin/BusinessIdCounter");
const Reservation = require("../models/superadmin/BusinessIdReservation");
const { reserveInvoiceId, createInvoice, updateFinanceTransaction } = require("../controllers/superadmin/financeController");

const response = () => ({
  set() { return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("invoice ID is generated while an external invoice reference remains editable", async (t) => {
  let sequence = 0;
  const reservations = new Map();
  t.mock.method(FinanceTransaction, "find", () => ({
    select: () => ({ lean: async () => [{ transactionId: "INV009" }] }),
  }));
  t.mock.method(Counter, "updateOne", async (_filter, update) => { sequence = Math.max(sequence, update.$max.sequence); });
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ sequence: ++sequence }));
  t.mock.method(Reservation, "create", async (record) => { reservations.set(record._id, record); });
  t.mock.method(Reservation, "findOneAndUpdate", async (filter) => {
    const record = reservations.get(filter._id);
    if (!record || record.claimed) return null;
    record.claimed = true;
    return record;
  });
  t.mock.method(FinanceTransaction, "create", async (transaction) => transaction);
  const reserved = response();
  await reserveInvoiceId({}, reserved);
  const body = {
    description: "Invoice", category: "Sales", account: "Main", amount: 100,
    transactionId: "MANUAL", invoice: "EXTERNAL-42",
    reservationToken: reserved.body.reservationToken,
  };
  const saved = response();
  await createInvoice({ body }, saved);
  assert.equal(saved.body.transaction.transactionId, "INV010");
  assert.equal(saved.body.transaction.invoice, "EXTERNAL-42");
  const replay = response();
  await createInvoice({ body }, replay);
  assert.equal(replay.statusCode, 409);

  let update;
  t.mock.method(FinanceTransaction, "findOneAndUpdate", async (_filter, data) => {
    update = data;
    return { transactionId: "INV-2025-0001", ...data };
  });
  const edited = response();
  await updateFinanceTransaction({ params: { id: "invoice" }, body: { transactionId: "OTHER", invoice: "EXTERNAL-43" } }, edited);
  assert.equal(edited.body.data.transactionId, "INV-2025-0001");
  assert.equal(update.invoice, "EXTERNAL-43");
  assert.equal(Object.hasOwn(update, "transactionId"), false);
});
