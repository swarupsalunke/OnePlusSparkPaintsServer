const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const { createUser, getNextUserId } = require("../controllers/superadmin/userController");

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
