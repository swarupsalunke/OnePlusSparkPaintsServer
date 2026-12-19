const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const {
  decryptAccountNumber,
  encryptAccountNumber,
} = require("../utils/secureBankDetails");
const {
  buildStockSummaryRequest,
  parseClosingStockValue,
} = require("../services/storeTallySyncService");
const Store = require("../models/superadmin/Store");
const StoreCounter = require("../models/superadmin/StoreCounter");
const DailyCashReport = require("../models/superadmin/DailyCashReport");
const Employee = require("../models/superadmin/employeeModel");
const EmployeeSalary = require("../models/superadmin/employeeSalaryModel");
const User = require("../models/superadmin/User");
const FollowUp = require("../models/superadmin/FollowUp");
const {
  getStoreIntegrations,
  getStoreOptions,
  saveStoreDraft,
  updateStore,
} = require("../controllers/superadmin/storeController");
const {
  getStoreAccessFilter,
  requireFollowUpStoreAccess,
} = require("../middleware/storeAccessMiddleware");
const { createDailyCashReport } = require("../controllers/superadmin/dailyCashReportController");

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
    if (filter.role?.$in) {
      userFilter = filter;
      return query([activeManager]);
    }
    if (filter.role === "STORE_OWNER") return query([]);
    return { select: async () => [] };
  });
  t.mock.method(EmployeeSalary, "find", () => ({
    select() { return Promise.resolve([]); },
  }));
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await getStoreOptions({ storeUser: { role: "SUPER_ADMIN" } }, res);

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
  assert.equal(managerSchema.path("assistantManagerUser").options.ref, "User");
  assert.equal(managerSchema.path("assignedStores").embeddedSchemaType.options.ref, "Store");
  assert.equal(DailyCashReport.schema.path("storeManagerUserId").options.ref, "User");
  assert.equal(Store.schema.path("ownerUsers").embeddedSchemaType.options.ref, "User");
  assert.equal(Store.schema.path("ownerAssignments").schema.path("owner").options.ref, "User");
  assert.ok(Store.schema.path("ownershipType").enumValues.includes("DISTRIBUTOR_OUTLET"));
  assert.equal(managerSchema.path("user").options.unique, undefined);
  assert.equal(FollowUp.schema.path("storeId").options.ref, "Store");
  assert.ok(User.schema.path("role").enumValues.includes("STORE_OWNER"));
});

test("incomplete store drafts persist whitelisted form data without requiring final-step fields", async (t) => {
  t.mock.method(StoreCounter, "findOneAndUpdate", async () => ({ sequence: 17 }));
  t.mock.method(Store.prototype, "save", async function () { return this; });
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await saveStoreDraft({
    body: {
      draftStep: 4,
      draftData: {
        storeName: "Draft Outlet",
        ownershipType: "FRANCHISE_OWNED",
        managerAssignment: { monthlySalesTarget: "50000" },
        bankDetails: [{ accountHolderName: "Owner", accountNumber: "123456789012" }],
        injected: "ignored",
      },
    },
    storeUser: { _id: new mongoose.Types.ObjectId(), role: "SUPER_ADMIN" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.draft.storeId, "STO-0017");
  assert.equal(res.body.draft.draftStep, 4);
  assert.equal(res.body.draft.draftData.storeName, "Draft Outlet");
  assert.equal(res.body.draft.draftData.injected, undefined);
  assert.equal(res.body.draft.draftData.bankDetails[0].accountNumber, undefined);
  const draft = new Store({ storeId: "STO-1", storeCode: "STR-1", isDraft: true });
  const incompleteStore = new Store({ storeId: "STO-2", storeCode: "STR-2" });
  await assert.doesNotReject(() => draft.validate());
  await assert.rejects(
    () => incompleteStore.validate(),
    (validationError) => Boolean(validationError.errors.storeName)
  );
});

test("store access filters limit owners and managers to their assigned stores", () => {
  const ownerId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const employeeId = new mongoose.Types.ObjectId();

  assert.deepEqual(getStoreAccessFilter({ _id: ownerId, role: "STORE_OWNER" }), {
    ownerUsers: ownerId,
    $and: [
      {
        $nor: [{
          ownerAssignments: {
            $elemMatch: { owner: ownerId, loginAccess: false },
          },
        }],
      },
      {
        $or: [
          { ownerAssignments: { $not: { $elemMatch: { owner: ownerId } } } },
          { ownerAssignments: { $elemMatch: { owner: ownerId, permissions: { $size: 0 } } } },
          { ownerAssignments: { $elemMatch: { owner: ownerId, permissions: "store:read" } } },
        ],
      },
    ],
  });
  const managerFilter = getStoreAccessFilter({
    _id: managerId,
    employee: employeeId,
    role: "STORE_MANAGER",
  });
  assert.equal(managerFilter.$or.length, 6);
  assert.ok(managerFilter.$or.some((assignment) =>
    assignment.$and?.[0]?.["managerAssignment.assistantManagerUser"] === managerId
  ));
  assert.deepEqual(
    getStoreAccessFilter({ _id: managerId, role: "STORE_MANAGER", assignedStoreIds: [employeeId] }).$or.at(-1),
    { _id: { $in: [employeeId] } }
  );
});

test("Franchise managers are scoped to assigned franchise-owned Stores only", () => {
  const managerId = new mongoose.Types.ObjectId();
  const storeId = new mongoose.Types.ObjectId();
  assert.ok(User.schema.path("role").enumValues.includes("FRANCHISE_MANAGER"));
  const filter = getStoreAccessFilter({
    _id: managerId,
    role: "FRANCHISE_MANAGER",
    assignedStoreIds: [storeId],
  });

  assert.deepEqual(filter.$and[0], { ownershipType: "FRANCHISE_OWNED" });
  assert.deepEqual(filter.$and[1].$or.at(-1), { _id: { $in: [storeId] } });
});

test("store managers cannot access recovery follow-ups for an unassigned store", async (t) => {
  const assignedStoreId = new mongoose.Types.ObjectId();
  const otherStoreId = new mongoose.Types.ObjectId();
  t.mock.method(Store, "find", () => ({
    select() { return this; },
    lean: async () => [{ _id: assignedStoreId }],
  }));
  t.mock.method(FollowUp, "findById", () => ({
    select() { return this; },
    lean: async () => ({ storeId: otherStoreId }),
  }));
  const req = {
    storeUser: { _id: new mongoose.Types.ObjectId(), role: "STORE_MANAGER" },
    params: { id: new mongoose.Types.ObjectId().toString() },
    body: {},
  };
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;

  await requireFollowUpStoreAccess(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 403);
  assert.equal(nextCalled, false);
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

  await getStoreOptions({ storeUser: { role: "SUPER_ADMIN" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.employees[0].hasUserAccount, true);
});

test("cashier assignment saves a manager and an employee and enforces handover and distinct people", async (t) => {
  const managerId = new mongoose.Types.ObjectId();
  const employeeId = new mongoose.Types.ObjectId();
  const oldEmployeeId = new mongoose.Types.ObjectId();
  const store = new Store({
    storeName: "Example", storeType: "Retail Store", address: "Address",
    cashier: oldEmployeeId,
    cashierAssignment: { primary: oldEmployeeId, effectiveDate: new Date("2026-01-01") },
  });
  t.mock.method(Store, "findById", () => ({ select: async () => store }));
  t.mock.method(store, "save", async () => store);
  t.mock.method(Employee, "find", async () => [{ _id: employeeId }]);
  let linkedEmployee = null;
  t.mock.method(User, "find", () => ({ select: async () => [{ _id: managerId, employee: linkedEmployee }] }));
  const response = () => ({
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const assignment = {
    primary: "", primaryUser: String(managerId), alternate: String(employeeId),
    effectiveDate: "2026-01-02", handoverVerified: true, takeoverVerified: true,
  };
  let res = response();
  await updateStore({ params: { id: String(store._id) }, body: { cashier: String(oldEmployeeId), cashierAssignment: assignment } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(String(store.cashierAssignment.primaryUser), String(managerId));
  assert.equal(String(store.cashierAssignment.alternate), String(employeeId));
  assert.equal(store.cashier, null);
  assert.equal(String(store.cashierAssignmentHistory.at(-1).assignment.primaryUser), String(managerId));

  res = response();
  await updateStore({ params: { id: String(store._id) }, body: { cashierAssignment: { ...assignment, primaryUser: "", primary: String(employeeId), alternate: "", handoverVerified: false } } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /handover and takeover/);

  linkedEmployee = employeeId;
  res = response();
  await updateStore({ params: { id: String(store._id) }, body: { cashierAssignment: assignment } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /different people/);
});

test("daily reports select the assigned manager or employee for the shift", async (t) => {
  const storeId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const employeeId = new mongoose.Types.ObjectId();
  const assignment = { primaryUser: managerId, alternate: employeeId, assignedShift: "MORNING", dailyReportPermission: true };
  const store = { _id: storeId, storeName: "Example", cashierAssignment: assignment, managerAssignment: { user: managerId }, employeeAssignmentDetails: [] };
  t.mock.method(Store, "findOne", () => ({
    select() { return this; }, populate() { return this; }, lean: async () => store,
  }));
  t.mock.method(User, "findOne", () => ({ select: async () => ({ _id: managerId, name: "Manager" }) }));
  t.mock.method(Employee, "findOne", () => ({ select: async () => ({ _id: employeeId, name: "Employee" }) }));
  t.mock.method(DailyCashReport, "findOne", () => ({ sort: async () => null }));
  t.mock.method(DailyCashReport, "create", async (data) => data);
  const response = () => ({
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const body = { reportDate: "2026-01-02", reportTime: "09:00", shift: "Morning", branch: "Example", storeName: "Example", storeId: String(storeId), openingCashBalance: 0 };
  let res = response();
  await createDailyCashReport({ body: { ...body, cashierId: String(managerId) } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(String(res.body.report.cashierId), String(managerId));
  res = response();
  await createDailyCashReport({ body: { ...body, shift: "Evening", cashierEmployeeId: String(employeeId) } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(String(res.body.report.cashierEmployeeId), String(employeeId));
  res = response();
  await createDailyCashReport({ body: { ...body, shift: "Evening", cashierId: String(managerId) } }, res);
  assert.equal(res.statusCode, 400);
  assignment.dailyReportPermission = false;
  res = response();
  await createDailyCashReport({ body: { ...body, cashierId: String(managerId) } }, res);
  assert.equal(res.statusCode, 400);
});
