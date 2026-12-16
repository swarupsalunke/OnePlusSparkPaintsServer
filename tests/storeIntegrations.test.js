const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  decryptAccountNumber,
  encryptAccountNumber,
} = require("../utils/secureBankDetails");
const {
  buildStockSummaryRequest,
  parseClosingStockValue,
} = require("../services/storeTallySyncService");
const Store = require("../models/superadmin/Store");
const DailyCashReport = require("../models/superadmin/DailyCashReport");
const Employee = require("../models/superadmin/employeeModel");
const EmployeeSalary = require("../models/superadmin/employeeSalaryModel");
const User = require("../models/superadmin/User");
const {
  getStoreIntegrations,
  getStoreOptions,
} = require("../controllers/superadmin/storeController");

const withEncryptionKey = (t) => {
  const previousKey = process.env.BANK_MASTER_ENCRYPTION_KEY;
  process.env.BANK_MASTER_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
  t.after(() => {
    if (previousKey === undefined) {
      delete process.env.BANK_MASTER_ENCRYPTION_KEY;
    } else {
      process.env.BANK_MASTER_ENCRYPTION_KEY = previousKey;
    }
  });
};

test("encrypts bank account numbers and only decrypts with a valid authentication tag", (t) => {
  withEncryptionKey(t);
  const accountNumber = "1234567890123456";
  const encrypted = encryptAccountNumber(accountNumber);

  assert.notEqual(encrypted.encrypted, accountNumber);
  assert.equal(decryptAccountNumber(encrypted), accountNumber);
  assert.throws(() => decryptAccountNumber({ ...encrypted, authTag: Buffer.alloc(16).toString("base64") }));
});

test("builds an escaped Tally request and parses only a stock summary total", () => {
  const request = buildStockSummaryRequest({
    tallyIntegration: {
      companyName: "Example & Sons",
      godownLocation: "Shop <1>",
    },
  }, new Date("2026-12-12T00:00:00.000Z"));

  assert.match(request, /Example &amp; Sons/);
  assert.match(request, /Shop &lt;1&gt;/);
  assert.match(request, /12-Dec-2026/);
  assert.equal(parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><DSPCLTOTVALUE>-850000.00</DSPCLTOTVALUE></ENVELOPE>"), -850000);
  assert.equal(parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><DSPCLTOTALVALUE>(1,234.50)</DSPCLTOTALVALUE></ENVELOPE>"), -1234.5);
  assert.throws(() => parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><OTHER>850000</OTHER></ENVELOPE>"));
});

test("store integrations expose only approved active bank assignments", async (t) => {
  const query = {
    populate() { return this; },
    async sort() {
      return [{
        toObject: () => ({
          bankAccounts: [
            { bankMasterAccount: { approved: true, isActive: true } },
            { bankMasterAccount: { approved: false, isActive: true } },
            { bankMasterAccount: { approved: true, isActive: false } },
            { bankMasterAccount: null },
          ],
        }),
      }];
    },
  };
  t.mock.method(Store, "find", () => query);
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getStoreIntegrations({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.stores[0].bankAccounts.length, 1);
  assert.equal(res.body.stores[0].bankAccounts[0].bankMasterAccount.approved, true);
});

test("store options return active manager-role users with role and department", async (t) => {
  const activeManager = {
    _id: "manager-user-id",
    userId: "USR001",
    name: "Store Manager",
    role: "STORE_MANAGER",
    department: "Retail",
  };
  const query = (rows) => ({
    select() { return this; },
    sort() { return Promise.resolve(rows); },
  });
  let userFilter;
  t.mock.method(Employee, "find", () => query([]));
  t.mock.method(User, "find", (filter) => {
    if (filter.role) {
      userFilter = filter;
      return query([activeManager]);
    }
    return { select: async () => [] };
  });
  t.mock.method(EmployeeSalary, "find", () => ({
    select() { return Promise.resolve([]); },
  }));
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await getStoreOptions({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(userFilter.status, "ACTIVE");
  assert.ok(userFilter.role.$in.includes("STORE_MANAGER"));
  assert.deepEqual(res.body.managers, [activeManager]);
  assert.equal(res.body.managers[0].department, "Retail");
});

test("store and daily-report schemas preserve User managers alongside legacy Employee references", () => {
  const managerSchema = Store.schema.path("managerAssignment").schema;
  assert.equal(managerSchema.path("user").options.ref, "User");
  assert.equal(managerSchema.path("employee").options.ref, "Employee");
  assert.equal(DailyCashReport.schema.path("storeManagerUserId").options.ref, "User");
});

test("store options identify employees who already have a linked user account", async (t) => {
  const employee = { _id: "employee-1", toObject: () => ({ _id: "employee-1", name: "Cashier" }) };
  t.mock.method(Employee, "find", () => ({
    select() { return this; },
    sort: async () => [employee],
  }));
  t.mock.method(User, "find", (filter) => filter.role
    ? { select() { return this; }, sort: async () => [] }
    : { select: async () => [{ employee: "employee-1" }] });
  t.mock.method(EmployeeSalary, "find", () => ({ select: async () => [] }));
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await getStoreOptions({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.employees[0].hasUserAccount, true);
});
