const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const { migrateMobileIndexes } = require("../allowSharedUserMobiles");
const {
  createUser,
  updateUser,
  previewUsersImport,
  confirmUsersImport,
} = require("../controllers/superadmin/userController");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("User Management creates a user even when another account has the same mobile", async (t) => {
  t.mock.method(User, "findOne", async (filter) => filter.mobile ? { _id: "other" } : null);
  t.mock.method(User, "find", () => ({ select: () => ({ lean: async () => [] }) }));
  t.mock.method(User, "create", async (data) => ({ toObject: () => data }));
  t.mock.method(bcrypt, "hash", async () => "hashed");
  const res = response();

  await createUser({ body: {
    name: "Cashier", email: "cashier@example.test", mobile: "1234567890",
    password: "example", role: "STORE_CASHIER",
  } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.mobile, "1234567890");
  assert.equal(res.body.user.password, undefined);
});

test("User Management still rejects a duplicate email", async (t) => {
  t.mock.method(User, "findOne", async (filter) => filter.email ? { _id: "other" } : null);
  const res = response();

  await createUser({ body: {
    name: "Cashier", email: "cashier@example.test", mobile: "1234567890",
    password: "example", role: "STORE_CASHIER",
  } }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "Email already exists");
});

test("user creation reports an unmigrated unique mobile index", async (t) => {
  t.mock.method(User, "findOne", async () => null);
  t.mock.method(User, "find", () => ({ select: () => ({ lean: async () => [] }) }));
  t.mock.method(User, "create", async () => {
    const error = new Error("duplicate index");
    error.code = 11000;
    error.keyPattern = { mobile: 1 };
    throw error;
  });
  t.mock.method(bcrypt, "hash", async () => "hashed");
  const res = response();

  await createUser({ body: {
    name: "Cashier", email: "cashier@example.test", mobile: "1234567890",
    password: "example", role: "STORE_CASHIER",
  } }, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /migration/);
});

test("User Management updates a mobile even when another user has it", async (t) => {
  const user = {
    role: "STORE_CASHIER", status: "ACTIVE", mobile: "0000000000",
    async save() {},
    toObject() { return { ...this }; },
  };
  t.mock.method(User, "findById", async () => user);
  t.mock.method(User, "findOne", async () => ({ _id: "other" }));
  const res = response();

  await updateUser({ params: { id: "id" }, body: { mobile: "1234567890" }, user: { role: "SUPER_ADMIN" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(user.mobile, "1234567890");
});

test("CSV preview and confirmation accept repeated mobile numbers", async (t) => {
  const query = { select() { return this; }, lean: async () => [] };
  t.mock.method(User, "find", () => query);
  t.mock.method(User, "findOne", async (filter) => filter.mobile ? { _id: "other" } : null);
  t.mock.method(User, "create", async (data) => data);
  t.mock.method(bcrypt, "hash", async () => "hashed");
  const csv = [
    "User ID,Name,Email,Mobile,Role,Department,Reporting To,Login Type,Status",
    "USR001,A,a@example.test,1234567890,STORE_EMPLOYEE,Store,,Email,ACTIVE",
    "USR002,B,b@example.test,1234567890,STORE_CASHIER,Store,,Email,ACTIVE",
  ].join("\n");
  const preview = response();

  await previewUsersImport({ file: { buffer: Buffer.from(csv) } }, preview);

  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.validRows.length, 2);
  const confirmation = response();
  await confirmUsersImport({
    body: { users: preview.body.validRows.map((row) => ({ ...row, password: "example" })) },
  }, confirmation);
  assert.equal(confirmation.statusCode, 200);
  assert.equal(confirmation.body.summary.created, 2);
});

test("mobile index migration previews safely and only replaces the unique mobile index", async () => {
  const operations = [];
  const collection = {
    indexes: async () => [
      { name: "_id_", key: { _id: 1 }, unique: true },
      { name: "mobile_1", key: { mobile: 1 }, unique: true },
      { name: "email_1", key: { email: 1 }, unique: true },
    ],
    dropIndex: async (name) => operations.push(["drop", name]),
    createIndex: async (key, options) => operations.push(["create", key, options]),
  };
  const preview = await migrateMobileIndexes(collection, false);
  assert.deepEqual(preview.uniqueIndexes, ["mobile_1"]);
  assert.deepEqual(operations, []);

  await migrateMobileIndexes(collection, true);
  assert.deepEqual(operations, [
    ["drop", "mobile_1"],
    ["create", { mobile: 1 }, { name: "mobile_lookup" }],
  ]);
});

test("mobile index migration leaves an existing non-unique lookup index untouched", async () => {
  const operations = [];
  const collection = {
    indexes: async () => [{ name: "mobile_lookup", key: { mobile: 1 } }],
    dropIndex: async () => operations.push("drop"),
    createIndex: async () => operations.push("create"),
  };
  await migrateMobileIndexes(collection, true);
  assert.deepEqual(operations, []);
});
