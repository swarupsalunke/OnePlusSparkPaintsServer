const test = require("node:test");
const assert = require("node:assert/strict");
const Lead = require("../models/superadmin/Lead");
const Counter = require("../models/superadmin/BusinessIdCounter");
const Reservation = require("../models/superadmin/BusinessIdReservation");
const { reserveLeadId, createLead, updateLead } = require("../controllers/superadmin/leadController");

const response = () => ({
  set(name, value) { this.headers = { ...this.headers, [name]: value }; return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const setup = (t) => {
  let sequence = 0;
  const reservations = new Map();
  t.mock.method(Lead, "find", () => ({
    select: () => ({ lean: async () => [{ leadNumber: "LED009" }, { leadNumber: "LED002" }] }),
  }));
  t.mock.method(Counter, "updateOne", async (_filter, update) => {
    sequence = Math.max(sequence, update.$max.sequence);
  });
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ sequence: ++sequence }));
  t.mock.method(Reservation, "create", async (record) => {
    reservations.set(record._id, { ...record, claimed: false });
  });
  t.mock.method(Reservation, "findOneAndUpdate", async (filter) => {
    const record = reservations.get(filter._id);
    if (!record || record.namespace !== filter.namespace || record.claimed) return null;
    record.claimed = true;
    return record;
  });
  t.mock.method(Reservation, "updateOne", async (filter) => {
    reservations.get(filter._id).claimed = false;
  });
  return reservations;
};

const leadBody = {
  leadName: "Example",
  companyName: "Example company",
  mobile: "1234567890",
  leadSource: "Referral",
};

test("reserves distinct IDs and saves the displayed ID exactly once", async (t) => {
  setup(t);
  t.mock.method(Lead, "create", async (lead) => lead);
  const first = response();
  const second = response();
  await Promise.all([reserveLeadId({}, first), reserveLeadId({}, second)]);
  assert.deepEqual(new Set([first.body.leadNumber, second.body.leadNumber]), new Set(["LED010", "LED011"]));
  assert.equal(first.headers["Cache-Control"], "no-store");

  const saved = response();
  await createLead({ body: { ...leadBody, leadNumber: "MANUAL", reservationToken: first.body.reservationToken } }, saved);
  assert.equal(saved.statusCode, 201);
  assert.equal(saved.body.lead.leadNumber, first.body.leadNumber);

  const replay = response();
  await createLead({ body: { ...leadBody, reservationToken: first.body.reservationToken } }, replay);
  assert.equal(replay.statusCode, 409);
});

test("legacy clients receive a backend ID and cannot supply their own", async (t) => {
  setup(t);
  t.mock.method(Lead, "create", async (lead) => lead);
  const res = response();
  await createLead({ body: { ...leadBody, leadNumber: "CUSTOM" } }, res);
  assert.equal(res.body.lead.leadNumber, "LED010");
});

test("failed validation releases the reservation for a retry", async (t) => {
  setup(t);
  let calls = 0;
  t.mock.method(Lead, "create", async (lead) => {
    if (++calls === 1) throw new Error("validation failed");
    return lead;
  });
  t.mock.method(console, "error", () => {});
  const reserved = response();
  await reserveLeadId({}, reserved);
  const req = { body: { ...leadBody, reservationToken: reserved.body.reservationToken } };
  const failed = response();
  await createLead(req, failed);
  assert.equal(failed.statusCode, 500);
  const retried = response();
  await createLead(req, retried);
  assert.equal(retried.body.lead.leadNumber, reserved.body.leadNumber);
});

test("editing a lead does not modify its existing ID", async (t) => {
  let update;
  t.mock.method(Lead, "findByIdAndUpdate", (_id, data) => {
    update = data;
    return { populate: async () => ({ leadNumber: "LD-2026-001" }) };
  });
  const res = response();
  await updateLead({ params: { id: "existing" }, body: { ...leadBody, leadNumber: "LED999" } }, res);
  assert.equal(res.body.lead.leadNumber, "LD-2026-001");
  assert.equal(Object.hasOwn(update, "leadNumber"), false);
});
