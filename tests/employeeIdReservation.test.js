const test = require("node:test");
const assert = require("node:assert/strict");
const Employee = require("../models/superadmin/employeeModel");
const Counter = require("../models/superadmin/BusinessIdCounter");
const Reservation = require("../models/superadmin/BusinessIdReservation");
const { reserveEmployeeId, createEmployee, updateEmployee } = require("../controllers/superadmin/employeeController");

const response = () => ({
  set(name, value) { this.headers = { ...this.headers, [name]: value }; return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("reserves and persists an employee ID without accepting a manually supplied ID", async (t) => {
  let sequence = 0;
  const reservations = new Map();
  t.mock.method(Employee, "find", () => ({
    select: () => ({ lean: async () => [{ employeeId: "EMP0009" }, { employeeId: "EMP002" }] }),
  }));
  t.mock.method(Employee, "findOne", async () => null);
  t.mock.method(Employee, "create", async (employee) => employee);
  t.mock.method(Counter, "updateOne", async (_filter, update) => { sequence = Math.max(sequence, update.$max.sequence); });
  t.mock.method(Counter, "findOneAndUpdate", async () => ({ sequence: ++sequence }));
  t.mock.method(Reservation, "create", async (record) => { reservations.set(record._id, record); });
  t.mock.method(Reservation, "findOneAndUpdate", async (filter) => {
    const record = reservations.get(filter._id);
    if (!record || record.claimed) return null;
    record.claimed = true;
    return record;
  });
  const reserved = response();
  await reserveEmployeeId({}, reserved);
  assert.equal(reserved.body.employeeId, "EMP010");

  const req = { body: {
    name: "Example",
    email: "example@example.com",
    mobile: "1234567890",
    employeeId: "MANUAL",
    reservationToken: reserved.body.reservationToken,
  } };
  const saved = response();
  await createEmployee(req, saved);
  assert.equal(saved.body.employee.employeeId, reserved.body.employeeId);
  const replay = response();
  await createEmployee(req, replay);
  assert.equal(replay.statusCode, 409);
});

test("employee edits preserve the existing employee ID", async (t) => {
  const employee = { employeeId: "EMP0001", save: async () => {} };
  t.mock.method(Employee, "findById", async () => employee);
  const res = response();
  await updateEmployee({ params: { id: "existing" }, body: { name: "Updated", employeeId: "EMP999" } }, res);
  assert.equal(res.body.employee.employeeId, "EMP0001");
  assert.equal(res.body.employee.name, "Updated");
});
