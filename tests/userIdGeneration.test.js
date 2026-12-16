const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const Employee = require("../models/superadmin/employeeModel");
const Store = require("../models/superadmin/Store");
const { createUser, getNextUserId, getUnlinkedStoreStaff } = require("../controllers/superadmin/userController");

const request = (userId) => ({
  body: {
    name: "Test User",
    email: "test@example.com",
    mobile: "1234567890",
    password: "password",
    role: "ACCOUNTANT",
    ...(userId !== undefined && { userId }),
  },
});

const response = () => ({
  set(name, value) {
    this.headers = { ...this.headers, [name]: value };
    return this;
  },
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("returns the next user ID for display before saving", async (t) => {
  mockUserQueries(t, [[{ userId: "USR009" }, { userId: "USR002" }]]);
  const res = response();

  await getNextUserId({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.userId, "USR010");
  assert.equal(res.headers["Cache-Control"], "no-store");
});

const mockUserQueries = (t, lists) => {
  t.mock.method(bcrypt, "hash", async () => "hashed");
  t.mock.method(User, "findOne", async () => null);
  t.mock.method(User, "find", () => ({
    select: () => ({ lean: async () => lists.shift() }),
  }));
};

test("generates the next numeric user ID despite gaps and ordering", async (t) => {
  mockUserQueries(t, [[{ userId: "USR009" }, { userId: "USR002" }]]);
  t.mock.method(User, "create", async (data) => ({
    toObject: () => data,
  }));
  const res = response();

  await createUser(request(), res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.userId, "USR010");
  assert.equal(res.body.user.password, undefined);
});

test("retries when another request takes the generated ID", async (t) => {
  mockUserQueries(t, [[], [{ userId: "USR001" }]]);
  const attempts = [];
  t.mock.method(User, "create", async (data) => {
    attempts.push(data.userId);
    if (attempts.length === 1) {
      const error = new Error("duplicate");
      error.code = 11000;
      error.keyPattern = { userId: 1 };
      throw error;
    }
    return { toObject: () => data };
  });
  const res = response();

  await createUser(request(""), res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(attempts, ["USR001", "USR002"]);
});

test("preserves explicitly supplied user IDs for existing API clients", async (t) => {
  mockUserQueries(t, []);
  t.mock.method(User, "create", async (data) => ({
    toObject: () => data,
  }));
  const res = response();

  await createUser(request(" CUSTOM-1 "), res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.userId, "CUSTOM-1");
});

test("still rejects an explicitly supplied duplicate user ID", async (t) => {
  t.mock.method(User, "findOne", async () => ({ userId: "USR001" }));
  const res = response();

  await createUser(request("USR001"), res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "USER_ID_EXISTS");
  assert.equal(res.body.message, "User ID already exists");
});

test("reports a conflict if a displayed ID is taken before insertion", async (t) => {
  mockUserQueries(t, []);
  t.mock.method(User, "create", async () => {
    const error = new Error("duplicate");
    error.code = 11000;
    error.keyPattern = { userId: 1 };
    throw error;
  });
  const res = response();

  await createUser(request("USR001"), res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "USER_ID_EXISTS");
});

test("creates a linked store employee account with the employee identity", async (t) => {
  const employeeId = "507f1f77bcf86cd799439011";
  mockUserQueries(t, [[]]);
  t.mock.method(Employee, "findById", async () => ({
    status: "ACTIVE", email: "test@example.com", mobile: "1234567890",
  }));
  t.mock.method(User, "exists", async () => null);
  t.mock.method(User, "create", async (data) => ({ toObject: () => data }));
  const req = request();
  Object.assign(req.body, { employee: employeeId, role: "STORE_EMPLOYEE" });
  const res = response();

  await createUser(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.employee, employeeId);
  assert.equal(res.body.user.role, "STORE_EMPLOYEE");
  assert.equal(res.body.user.password, undefined);
});

test("rejects account creation for an employee already linked to a user", async (t) => {
  t.mock.method(Employee, "findById", async () => ({
    status: "ACTIVE", email: "test@example.com", mobile: "1234567890",
  }));
  t.mock.method(User, "exists", async () => ({ _id: "existing" }));
  const req = request();
  Object.assign(req.body, { employee: "507f1f77bcf86cd799439011", role: "STORE_CASHIER" });
  const res = response();

  await createUser(req, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /already exists/);
});

test("rejects account creation when employee email or mobile differs", async (t) => {
  t.mock.method(Employee, "findById", async () => ({
    status: "ACTIVE", email: "other@example.com", mobile: "1234567890",
  }));
  const req = request();
  Object.assign(req.body, { employee: "507f1f77bcf86cd799439011", role: "STORE_EMPLOYEE" });
  const res = response();

  await createUser(req, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /matching email and mobile/);
});

test("lists saved store staff without accounts once and preserves cashier roles", async (t) => {
  const query = (rows) => ({ select() { return this; }, lean: async () => rows });
  t.mock.method(Store, "find", () => query([
    {
      storeName: "Store A",
      employeeAssignments: ["employee-1", "employee-2"],
      employeeAssignmentDetails: [{ employee: "employee-1" }],
      cashierAssignment: { primary: "employee-1" },
    },
    { storeName: "Store B", cashier: "employee-1" },
  ]));
  t.mock.method(Employee, "find", () => query([
    { _id: "employee-1", employeeId: "EMP1", name: "Cashier", status: "ACTIVE" },
    { _id: "employee-2", employeeId: "EMP2", name: "Linked employee", status: "ACTIVE" },
  ]));
  t.mock.method(User, "find", () => query([{ employee: "employee-2" }]));
  const res = response();

  await getUnlinkedStoreStaff({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.staff.length, 1);
  assert.equal(res.body.staff[0].role, "STORE_CASHIER");
  assert.deepEqual(res.body.staff[0].stores, ["Store A", "Store B"]);
});

test("returns no unlinked staff for stores without assignments", async (t) => {
  t.mock.method(Store, "find", () => ({
    select() { return this; },
    lean: async () => [{ storeName: "Empty" }],
  }));
  const res = response();

  await getUnlinkedStoreStaff({}, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.staff, []);
});
