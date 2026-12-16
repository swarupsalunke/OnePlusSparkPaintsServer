const mongoose = require("mongoose");
const axios = require("axios");
const cloudinary = require("../../config/cloudinary");
const Employee = require("../../models/superadmin/employeeModel");
const EmployeeSalary = require("../../models/superadmin/employeeSalaryModel");
const CompanyBankAccount = require("../../models/superadmin/CompanyBankAccount");
const Store = require("../../models/superadmin/Store");
const StoreCounter = require("../../models/superadmin/StoreCounter");
const User = require("../../models/superadmin/User");
const { syncStoreTally } = require("../../services/storeTallySyncService");
const { encryptAccountNumber } = require("../../utils/secureBankDetails");
const { getStoreAccessFilter, ADMIN_ROLES } = require("../../middleware/storeAccessMiddleware");

const storeFields = [
  "storeName",
  "storeType",
  "address",
  "city",
  "district",
  "state",
  "pinCode",
  "contactNumber",
  "email",
  "openingDate",
  "openingTime",
  "closingTime",
  "openingPhoto",
  "closingPhoto",
  "weeklyHoliday",
  "status",
  "erpIntegrationEnabled",
  "documents",
  "managementNotes",
  "financialSettings",
  "bankAccounts",
  "bankDetails",
];
const managerUserRoles = [
  "STORE_MANAGER",
  "SALES_MANAGER",
  "PRODUCTION_MANAGER",
  "ACCOUNT_MANAGER",
  "MARKETING_MANAGER",
  "MANAGER",
];
const resolveStoreOwners = async (ownerIds = []) => {
  if (!Array.isArray(ownerIds)) throw new Error("Store owners must be a list");
  const ids = normalizeIds(ownerIds);
  if (ids.length !== ownerIds.length) throw new Error("Select each store owner only once");
  if (!ids.length) return [];
  const owners = await User.find({
    _id: { $in: ids },
    role: "STORE_OWNER",
    status: "ACTIVE",
  }).select("_id");
  if (owners.length !== ids.length) throw new Error("Select active Store Owner accounts");
  return ids;
};
const sanitizeStoreForUser = (store, user) => {
  if (
    !store ||
    ADMIN_ROLES.includes(user?.role) ||
    user?.role === "STORE_OWNER" ||
    user?.permissions?.includes("store:financial:view")
  ) return store;
  const data = store.toObject ? store.toObject() : { ...store };
  delete data.financialSettings;
  delete data.bankAccounts;
  delete data.bankDetails;
  if (data.tallyIntegration) {
    delete data.tallyIntegration.closingStockValue;
    delete data.tallyIntegration.valuationDate;
  }
  if (data.managerAssignment) {
    delete data.managerAssignment.fixedMonthlySalary;
    delete data.managerAssignment.monthlySalesTarget;
    delete data.managerAssignment.monthlyCollectionTarget;
    delete data.managerAssignment.expenseApprovalLimit;
    delete data.managerAssignment.discountApprovalLimit;
    delete data.managerAssignment.incentivePolicy;
  }
  return data;
};

const nextStoreNumbers = async () => {
  const counter = await StoreCounter.findOneAndUpdate(
    { _id: "store" },
    { $inc: { sequence: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const number = String(counter.sequence).padStart(4, "0");
  return { storeId: `STO-${number}`, storeCode: `STR-${number}` };
};

const normalizeIds = (ids = []) =>
  [...new Set(ids.map(String).filter((id) => mongoose.isValidObjectId(id)))];

const getActiveEmployees = async (ids) => {
  const validIds = normalizeIds(ids);
  if (validIds.length !== ids.length) {
    throw new Error("One or more selected employees are invalid");
  }
  const employees = await Employee.find({ _id: { $in: validIds }, status: "ACTIVE" });
  if (employees.length !== validIds.length) {
    throw new Error("Select active employees from Employee Master");
  }
  return employees;
};

const getStoreOptions = async (req, res) => {
  try {
    const [employees, managers, owners] = await Promise.all([
      Employee.find({ status: "ACTIVE" })
        .select("employeeId name mobile email designation joiningDate status")
        .sort({ name: 1 }),
      User.find({
        status: "ACTIVE",
        role: { $in: managerUserRoles },
      })
        .select("userId name email mobile role department designation status")
        .sort({ name: 1 }),
      User.find({ status: "ACTIVE", role: "STORE_OWNER" })
        .select("userId name email mobile role status")
        .sort({ name: 1 }),
    ]);
    const employeeIds = employees.map((employee) => employee._id);
    const [salaries, linkedUsers] = await Promise.all([
      EmployeeSalary.find({ employee: { $in: employeeIds } }).select("employee basicSalary"),
      User.find({ employee: { $in: employeeIds } }).select("employee"),
    ]);
    const linkedEmployeeIds = new Set(linkedUsers.map((user) => String(user.employee)));
    const salaryByEmployee = new Map(
      salaries.map((salary) => [String(salary.employee), salary.basicSalary])
    );
    return res.status(200).json({
      success: true,
      employees: employees.map((employee) => {
        const data = employee.toObject();
        if (ADMIN_ROLES.includes(req.storeUser?.role)) {
          data.monthlySalary = salaryByEmployee.get(String(employee._id)) || 0;
          data.hasUserAccount = linkedEmployeeIds.has(String(employee._id));
        }
        return data;
      }),
      managers,
      owners,
    });
  } catch (error) {
    console.error("Get store options error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch store employee options" });
  }
};

const resolveEmployeeAssignments = async (rows = [], existingEmployeeIds = []) => {
  if (!Array.isArray(rows)) throw new Error("Employee assignments must be a list");
  const ids = normalizeIds(rows.map((row) => row.employee));
  if (ids.length !== rows.length) throw new Error("Select each employee only once");
  const employees = await Employee.find({ _id: { $in: ids } });
  if (employees.length !== ids.length) throw new Error("One or more selected employees are unavailable");
  const existingIds = new Set(existingEmployeeIds.map(String));
  const newlyAssignedInactive = employees.find(
    (employee) => employee.status !== "ACTIVE" && !existingIds.has(String(employee._id))
  );
  if (newlyAssignedInactive) {
    throw new Error(`${newlyAssignedInactive.name} is not active in Employee Master`);
  }
  const salaries = await EmployeeSalary.find({ employee: { $in: ids } });
  const salaryByEmployee = new Map(salaries.map((salary) => [String(salary.employee), salary]));
  const employeeById = new Map(employees.map((employee) => [String(employee._id), employee]));

  const assignments = rows.map((row) => {
    const employee = employeeById.get(String(row.employee));
    const salary = salaryByEmployee.get(String(employee._id));
    const monthlySalary = row.monthlySalary === undefined || row.monthlySalary === ""
      ? salary?.basicSalary || 0
      : Number(row.monthlySalary);
    const incentivePercent = row.incentivePercent === undefined || row.incentivePercent === ""
      ? 0
      : Number(row.incentivePercent);
    const joiningDate = row.joiningDate
      ? new Date(row.joiningDate)
      : employee.joiningDate || null;
    const assignmentDate = row.assignmentDate ? new Date(row.assignmentDate) : new Date();
    if (!Number.isFinite(monthlySalary) || monthlySalary < 0 ||
        !Number.isFinite(incentivePercent) || incentivePercent < 0 ||
        (row.joiningDate && Number.isNaN(joiningDate.getTime())) ||
        Number.isNaN(assignmentDate.getTime())) {
      throw new Error(`Enter valid salary, incentive, joining date and assignment date values for ${employee.name}`);
    }
    return {
      employee: employee._id,
      employeeId: employee.employeeId || "",
      name: employee.name,
      contactNumber: employee.mobile || "",
      designation: row.designation || employee.designation || "",
      monthlySalary,
      incentivePercent,
      joiningDate,
      assignmentDate,
      employmentStatus: row.employmentStatus || employee.status,
      incentivePolicy: {
        ...(row.incentivePolicy || {}),
        cashSales: row.incentivePolicy?.cashSales ?? incentivePercent,
      },
    };
  });
  return { ids, assignments };
};

const syncEmployeeSalary = async (assignment) => {
  const currentSalary = await EmployeeSalary.findOne({ employee: assignment.employee });
  const allowances = currentSalary?.allowances || 0;
  const deductions = currentSalary?.deductions || 0;
  const netSalary = Number(assignment.monthlySalary) + allowances - deductions;
  if (netSalary < 0) {
    throw new Error(`${assignment.name}'s salary cannot be lower than existing payroll deductions`);
  }
  await EmployeeSalary.findOneAndUpdate(
    { employee: assignment.employee },
    {
      employee: assignment.employee,
      basicSalary: assignment.monthlySalary,
      allowances,
      deductions,
      netSalary,
    },
    { new: true, upsert: true, runValidators: true }
  );
};

const cashierSnapshot = (assignment) => {
  if (!assignment) return null;
  const snapshot = assignment.toObject ? assignment.toObject() : assignment;
  const { updatedAt, ...stableFields } = snapshot;
  return stableFields;
};

const resolveCashierAssignment = async (input = {}, fallbackPrimary = null) => {
  const primaryId = input.primary !== undefined ? input.primary || "" : fallbackPrimary || "";
  const alternateId = input.alternate || "";
  const primaryUserId = input.primaryUser || "";
  const alternateUserId = input.alternateUser || "";
  if ((primaryId && primaryUserId) || (alternateId && alternateUserId)) {
    throw new Error("Select only one person for each cashier position");
  }
  if ((alternateId || alternateUserId) && !(primaryId || primaryUserId)) {
    throw new Error("Assign a primary cashier before adding an alternate cashier");
  }
  if ((primaryId || alternateId || primaryUserId || alternateUserId) && !input.effectiveDate) {
    throw new Error("Cashier assignment effective date is required");
  }
  if ((primaryId && alternateId && String(primaryId) === String(alternateId)) ||
      (primaryUserId && alternateUserId && String(primaryUserId) === String(alternateUserId))) {
    throw new Error("Primary and alternate cashier must be different people");
  }
  const ids = [primaryId, alternateId].filter(Boolean);
  const employees = ids.length ? await getActiveEmployees(ids) : [];
  const userIds = [primaryUserId, alternateUserId].filter(Boolean);
  if (userIds.some((id) => !mongoose.isValidObjectId(id))) {
    throw new Error("Select a valid manager cashier");
  }
  const users = userIds.length ? await User.find({
    _id: { $in: userIds }, status: "ACTIVE", role: { $in: managerUserRoles },
  }).select("_id employee") : [];
  if (users.length !== userIds.length) throw new Error("Select an active manager cashier");
  if (users.some((user) => user.employee && ids.some((id) => String(id) === String(user.employee)))) {
    throw new Error("Primary and alternate cashier must be different people");
  }
  const employeeById = new Map(employees.map((employee) => [String(employee._id), employee]));
  if (primaryId && !employeeById.has(String(primaryId))) {
    throw new Error("Select an active primary cashier");
  }
  if (alternateId && !employeeById.has(String(alternateId))) {
    throw new Error("Select an active alternate cashier");
  }
  return {
    assignment: {
      primary: primaryId || null,
      alternate: alternateId || null,
      primaryUser: primaryUserId || null,
      alternateUser: alternateUserId || null,
      assignedShift: input.assignedShift || "FULL_DAY",
      effectiveDate: input.effectiveDate ? new Date(input.effectiveDate) : null,
      cashHandlingPermission: input.cashHandlingPermission !== false,
      dailyReportPermission: input.dailyReportPermission !== false,
      expenseEntryPermission: input.expenseEntryPermission === true,
      updatedAt: new Date(),
    },
    handoverVerified: input.handoverVerified === true,
    takeoverVerified: input.takeoverVerified === true,
  };
};

const validateTallyIntegration = (input = {}, previous = {}) => {
  if (input.enabled && (!String(input.companyName || "").trim() || !String(input.godownLocation || "").trim())) {
    throw new Error("Tally Company and Godown / Location are required when integration is enabled");
  }
  const enabled = input.enabled === true;
  const companyName = String(input.companyName || "").trim();
  const godownLocation = String(input.godownLocation || "").trim();
  const sameMapping = enabled === previous.enabled &&
    companyName === previous.companyName &&
    godownLocation === previous.godownLocation;
  return {
    enabled,
    companyName,
    godownLocation,
    syncFrequency: input.syncFrequency || "30_MINUTES",
    status: !enabled
      ? "NOT_CONNECTED"
      : sameMapping
        ? previous.status || "PENDING_CONFIGURATION"
        : "PENDING_CONFIGURATION",
    closingStockValue: sameMapping ? previous.closingStockValue : null,
    valuationDate: sameMapping ? previous.valuationDate : null,
    lastSyncedAt: sameMapping ? previous.lastSyncedAt : null,
    lastAttemptedAt: sameMapping ? previous.lastAttemptedAt : null,
  };
};

const sanitizeBankAccounts = async (accounts) =>
  validateBankAccounts(accounts);

async function validateBankAccounts(accounts = []) {
  if (!Array.isArray(accounts)) throw new Error("Bank accounts must be a list");
  if (accounts.filter((account) => account.isPrimary).length > 1) {
    throw new Error("Only one primary receiving account can be selected");
  }
  const ids = normalizeIds(accounts.map((account) =>
    account.bankMasterAccount?._id || account.bankMasterAccount
  ));
  if (ids.length !== accounts.length) throw new Error("Choose approved company bank accounts from Bank Master");
  if (new Set(ids).size !== ids.length) throw new Error("The same bank account cannot be assigned twice");
  const approvedAccounts = await CompanyBankAccount.find({
    _id: { $in: ids },
    isActive: true,
    approved: true,
  }).select("_id");
  if (approvedAccounts.length !== ids.length) {
    throw new Error("Only active, approved Bank Master accounts can be assigned to a store");
  }
  return accounts.map((account, index) => ({
    bankMasterAccount: ids[index],
    isPrimary: account.isPrimary === true,
  }));
}

const sanitizeStoreBankDetails = (details, storeName, currentDetails = []) => {
  if (!Array.isArray(details)) throw new Error("Bank details must be a list");
  if (details.length && !String(storeName || "").trim()) {
    throw new Error("Save a store name before adding bank details");
  }

  return details.map((detail) => {
    if (!detail || typeof detail !== "object") {
      throw new Error("Each bank detail must be an object");
    }
    const accountHolderName = String(detail.accountHolderName || "").trim();
    const ifscCode = String(detail.ifscCode || "").trim().toUpperCase();
    const accountType = detail.accountType || "CURRENT";
    const accountNumber = String(detail.accountNumber || "").replace(/\s/g, "");
    const existing = detail._id
      ? currentDetails.find((item) => String(item._id) === String(detail._id))
      : null;

    if (detail._id && !existing) {
      throw new Error("Bank details do not belong to this store");
    }
    if (!accountHolderName ||
        !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode) ||
        (accountNumber && !/^\d{9,18}$/.test(accountNumber)) ||
        (!existing && !/^\d{9,18}$/.test(accountNumber)) ||
        !["CURRENT", "SAVINGS", "CASH_CREDIT", "OTHER"].includes(accountType)) {
      throw new Error("Enter a valid account holder, 9–18 digit account number, IFSC code and account type");
    }

    const encryptedAccount = accountNumber
      ? encryptAccountNumber(accountNumber)
      : null;
    if (!encryptedAccount && !existing?.accountNumberEncrypted) {
      throw new Error("Enter an account number for each new bank detail");
    }

    return {
      ...(existing ? { _id: existing._id } : {}),
      accountHolderName,
      branchName: String(storeName).trim(),
      accountNumberEncrypted: encryptedAccount?.encrypted || existing.accountNumberEncrypted,
      encryptionIv: encryptedAccount?.iv || existing.encryptionIv,
      encryptionAuthTag: encryptedAccount?.authTag || existing.encryptionAuthTag,
      accountNumberLast4: encryptedAccount
        ? accountNumber.slice(-4)
        : existing.accountNumberLast4,
      ifscCode,
      upiId: String(detail.upiId || "").trim(),
      merchantQrPosId: String(detail.merchantQrPosId || "").trim(),
      accountType,
    };
  });
};
exports.sanitizeStoreBankDetails = sanitizeStoreBankDetails;

const managerDetails = async (input) => {
  if (!input || (!input.employee && !input.user)) return null;
  if (!input.effectiveDate || !Number.isFinite(Number(input.fixedMonthlySalary)) || Number(input.fixedMonthlySalary) < 0) {
    throw new Error("Manager assignment date and a valid fixed monthly salary are required");
  }
  if (input.user) {
    if (!mongoose.isValidObjectId(input.user)) {
      throw new Error("Select a valid manager from User Management");
    }
    const user = await User.findOne({
      _id: input.user,
      status: "ACTIVE",
      role: { $in: managerUserRoles },
    }).select("_id userId name mobile email role department designation");
    if (!user) throw new Error("Select an active manager account from User Management");
    return {
      user: user._id,
      userId: user.userId || "",
      role: user.role || "",
      department: user.department || "",
      employee: null,
      employeeId: "",
      name: user.name,
      contactNumber: user.mobile || "",
      email: user.email || "",
      designation: user.designation || user.role || "",
      effectiveDate: input.effectiveDate,
      fixedMonthlySalary: Number(input.fixedMonthlySalary) || 0,
      monthlySalesTarget: Number(input.monthlySalesTarget) || 0,
      monthlyCollectionTarget: Number(input.monthlyCollectionTarget) || 0,
      expenseApprovalLimit: Number(input.expenseApprovalLimit) || 0,
      discountApprovalLimit: Number(input.discountApprovalLimit) || 0,
      employmentStatus: input.employmentStatus || "ACTIVE",
      incentivePolicy: input.incentivePolicy || {},
      updatedAt: new Date(),
    };
  }
  const [employee] = await getActiveEmployees([input.employee]);
  return {
    user: null,
    userId: "",
    role: "",
    department: employee.department || "",
    employee: employee._id,
    employeeId: employee.employeeId || "",
    name: employee.name,
    contactNumber: employee.mobile || "",
    email: employee.email || "",
    designation: employee.designation || "",
    effectiveDate: input.effectiveDate || new Date(),
    fixedMonthlySalary: Number(input.fixedMonthlySalary) || 0,
    monthlySalesTarget: Number(input.monthlySalesTarget) || 0,
    monthlyCollectionTarget: Number(input.monthlyCollectionTarget) || 0,
    expenseApprovalLimit: Number(input.expenseApprovalLimit) || 0,
    discountApprovalLimit: Number(input.discountApprovalLimit) || 0,
    employmentStatus: input.employmentStatus || employee.status,
    incentivePolicy: input.incentivePolicy || {},
    updatedAt: new Date(),
  };
};

const managerSnapshot = (assignment) => {
  if (!assignment) return null;
  const snapshot = assignment.toObject ? assignment.toObject() : assignment;
  const { updatedAt, ...stableFields } = snapshot;
  return stableFields;
};

const syncManagerSalary = async (assignment) => {
  if (!assignment?.employee) return;
  const salary = Number(assignment.fixedMonthlySalary);
  const currentSalary = await EmployeeSalary.findOne({ employee: assignment.employee });
  const allowances = currentSalary?.allowances || 0;
  const deductions = currentSalary?.deductions || 0;
  const netSalary = salary + allowances - deductions;
  if (netSalary < 0) {
    throw new Error("Manager salary cannot be lower than existing payroll deductions");
  }
  await EmployeeSalary.findOneAndUpdate(
    { employee: assignment.employee },
    {
      employee: assignment.employee,
      basicSalary: salary,
      allowances,
      deductions,
      netSalary,
    },
    { new: true, upsert: true, runValidators: true }
  );
};

const ensureNoAssignmentConflict = async (employeeIds, storeId, transfer) => {
  if (!employeeIds.length) return [];
  const otherStores = await Store.find({
    _id: { $ne: storeId || null },
    $or: [
      { employeeAssignments: { $in: employeeIds } },
      { "employeeAssignmentDetails.employee": { $in: employeeIds } },
    ],
  });
  if (otherStores.length && !transfer) {
    throw new Error("Selected employees are already assigned to another store. Enable transfer to move them.");
  }
  const managerAssignments = await Store.find({
    _id: { $ne: storeId || null },
    "managerAssignment.employee": { $in: employeeIds },
  }).select("storeName");
  if (managerAssignments.length) {
    throw new Error(`Change the manager assignment at ${managerAssignments[0].storeName} before transferring that employee.`);
  }
  return otherStores;
};

const recordEmployeeTransfers = async (sourceStores, employeeIds, targetStoreName) => {
  const selectedIds = new Set(employeeIds.map(String));
  for (const source of sourceStores) {
    const removed = source.employeeAssignmentDetails.filter((assignment) =>
      selectedIds.has(String(assignment.employee))
    );
    removed.forEach((assignment) => {
      source.employeeAssignmentHistory.push({
        employee: assignment.employee,
        employeeId: assignment.employeeId,
        name: assignment.name,
        designation: assignment.designation,
        action: "TRANSFERRED",
        effectiveFrom: assignment.assignmentDate || assignment.joiningDate || new Date(),
        effectiveTo: new Date(),
        targetStore: targetStoreName,
        monthlySalary: assignment.monthlySalary,
        incentivePercent: assignment.incentivePercent,
        employmentStatus: assignment.employmentStatus,
        joiningDate: assignment.joiningDate,
      });
    });
    source.employeeAssignmentDetails = source.employeeAssignmentDetails.filter(
      (assignment) => !selectedIds.has(String(assignment.employee))
    );
    source.employeeAssignments = source.employeeAssignments.filter(
      (employeeId) => !selectedIds.has(String(employeeId))
    );
    await source.save();
  }
};

const applyEmployeeAssignments = async (store, assignments) => {
  const previousByEmployee = new Map(
    store.employeeAssignmentDetails.map((assignment) => [String(assignment.employee), assignment])
  );
  const nextIds = new Set(assignments.map((assignment) => String(assignment.employee)));
  store.employeeAssignmentDetails.forEach((previous) => {
    if (!nextIds.has(String(previous.employee))) {
      store.employeeAssignmentHistory.push({
        employee: previous.employee,
        employeeId: previous.employeeId,
        name: previous.name,
        designation: previous.designation,
        action: "REMOVED",
        effectiveFrom: previous.assignmentDate || new Date(),
        effectiveTo: new Date(),
        monthlySalary: previous.monthlySalary,
        incentivePercent: previous.incentivePercent,
        employmentStatus: previous.employmentStatus,
        joiningDate: previous.joiningDate,
      });
    }
  });

  for (const assignment of assignments) {
    const previous = previousByEmployee.get(String(assignment.employee));
    const changed = !previous ||
      Number(previous.monthlySalary) !== Number(assignment.monthlySalary) ||
      Number(previous.incentivePercent) !== Number(assignment.incentivePercent) ||
      previous.employmentStatus !== assignment.employmentStatus ||
      previous.designation !== assignment.designation ||
      new Date(previous.joiningDate || 0).getTime() !== new Date(assignment.joiningDate || 0).getTime() ||
      new Date(previous.assignmentDate).getTime() !== new Date(assignment.assignmentDate).getTime();
    if (changed) {
      store.employeeAssignmentHistory.push({
        employee: assignment.employee,
        employeeId: assignment.employeeId,
        name: assignment.name,
        designation: assignment.designation,
        action: previous ? "UPDATED" : "ASSIGNED",
        effectiveFrom: assignment.assignmentDate || new Date(),
        monthlySalary: assignment.monthlySalary,
        incentivePercent: assignment.incentivePercent,
        employmentStatus: assignment.employmentStatus,
        joiningDate: assignment.joiningDate,
      });
      await syncEmployeeSalary(assignment);
    }
  }
  store.employeeAssignmentDetails = assignments;
  store.employeeAssignments = assignments.map((assignment) => assignment.employee);
};

const applyCashierAssignment = (store, resolved, requiresHandoverVerification) => {
  const { assignment, handoverVerified, takeoverVerified } = resolved;
  const previous = store.cashierAssignment;
  const previousSnapshot = cashierSnapshot(previous) || {};
  const assignmentSnapshot = cashierSnapshot(assignment) || {};
  const changed = JSON.stringify(previousSnapshot) !== JSON.stringify(assignmentSnapshot);
  const cashierOrShiftChanged =
    String(previousSnapshot.primary || "") !== String(assignmentSnapshot.primary || "") ||
    String(previousSnapshot.alternate || "") !== String(assignmentSnapshot.alternate || "") ||
    String(previousSnapshot.primaryUser || "") !== String(assignmentSnapshot.primaryUser || "") ||
    String(previousSnapshot.alternateUser || "") !== String(assignmentSnapshot.alternateUser || "") ||
    previousSnapshot.assignedShift !== assignmentSnapshot.assignedShift;
  if (cashierOrShiftChanged && requiresHandoverVerification && (!handoverVerified || !takeoverVerified)) {
    throw new Error("Verify both cashier handover and takeover before changing cashier or shift");
  }
  if (changed) {
    store.cashierAssignmentHistory.push({
      assignment,
      effectiveFrom: assignment.effectiveDate || new Date(),
      handoverVerified,
      takeoverVerified,
    });
  }
  store.cashierAssignment = assignment;
  store.cashier = assignment.primary || null;
};

const pickStoreFields = (body) =>
  Object.fromEntries(storeFields.filter((field) => body[field] !== undefined).map((field) => [field, body[field]]));

const publicStore = (store) => {
  const data = store.toObject();
  data.bankDetails = (data.bankDetails || []).map(({
    accountNumberEncrypted,
    encryptionIv,
    encryptionAuthTag,
    ...details
  }) => details);
  return data;
};
exports.publicStore = publicStore;

const sendStoreDocumentDownload = (res, download, name) => {
  const fileName = String(name || "store-document")
    .replace(/[\\/\r\n"]/g, "_")
    .trim() || "store-document";
  res.attachment(fileName);
  res.set("Content-Type", "application/octet-stream");
  res.set("X-Content-Type-Options", "nosniff");
  download.data.on("error", (error) => {
    console.error("Store document download stream error:", error.message);
    if (res.headersSent) res.destroy(error);
    else res.status(502).json({ success: false, message: "Failed to download store document" });
  });
  return download.data.pipe(res);
};

const fetchStoreDocumentDownload = (url) =>
  axios.get(url, {
    responseType: "stream",
    timeout: 30000,
    maxRedirects: 0,
    validateStatus: (status) => status === 200,
  });

exports.uploadStoreDocument = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Select a document to upload" });
    }
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "stores/documents", resource_type: "auto" },
        (error, uploadResult) => (error ? reject(error) : resolve(uploadResult))
      );
      stream.end(req.file.buffer);
    });
    return res.status(200).json({
      success: true,
      document: {
        name: req.file.originalname,
        url: result.secure_url,
        publicId: result.public_id,
      },
    });
  } catch (error) {
    console.error("Store document upload error:", error);
    return res.status(500).json({ success: false, message: "Failed to upload store document" });
  }
};

exports.downloadStoreDocument = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.documentId)) {
      return res.status(400).json({ success: false, message: "Invalid store or document ID" });
    }
    const store = await Store.findById(req.params.id).select("documents");
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });
    const document = store.documents.id(req.params.documentId);
    if (!document) return res.status(404).json({ success: false, message: "Store document not found" });

    const documentUrl = new URL(document.url);
    if (documentUrl.protocol !== "https:" || documentUrl.hostname !== "res.cloudinary.com") {
      return res.status(502).json({ success: false, message: "Store document URL is not supported" });
    }
    const download = await fetchStoreDocumentDownload(documentUrl.toString());
    return sendStoreDocumentDownload(res, download, document.name);
  } catch (error) {
    console.error("Store document download error:", error.message);
    if (res.headersSent) return res.destroy(error);
    return res.status(502).json({ success: false, message: "Failed to download store document" });
  }
};

exports.downloadUploadedStoreDocument = async (req, res) => {
  if (typeof req.body?.url !== "string" || !req.body.url.trim() ||
      typeof req.body?.name !== "string" || !req.body.name.trim()) {
    return res.status(400).json({ success: false, message: "Document URL and name are required" });
  }
  let documentUrl;
  try {
    documentUrl = new URL(req.body.url);
  } catch {
    return res.status(400).json({ success: false, message: "Uploaded store document URL is invalid" });
  }
  if (documentUrl.protocol !== "https:" ||
      documentUrl.hostname !== "res.cloudinary.com" ||
      documentUrl.port ||
      documentUrl.username ||
      documentUrl.password ||
      !documentUrl.pathname.includes("/stores/documents/")) {
    return res.status(400).json({ success: false, message: "Uploaded store document URL is not supported" });
  }
  try {
    const download = await fetchStoreDocumentDownload(documentUrl.toString());
    return sendStoreDocumentDownload(res, download, req.body.name);
  } catch (error) {
    console.error("Uploaded store document download error:", error.message);
    if (res.headersSent) return res.destroy(error);
    return res.status(502).json({ success: false, message: "Failed to download uploaded store document" });
  }
};

const populateStoreForIntegration = (query) =>
  query
    .populate("managerAssignment.user", "userId name designation mobile email role department status")
    .populate("managerAssignment.employee", "employeeId name designation mobile email status")
    .populate("cashierAssignment.primary", "employeeId name designation mobile status")
    .populate("cashierAssignment.alternate", "employeeId name designation mobile status")
    .populate("cashierAssignment.primaryUser", "userId name designation mobile status")
    .populate("cashierAssignment.alternateUser", "userId name designation mobile status")
    .populate("employeeAssignmentDetails.employee", "employeeId name designation mobile joiningDate status")
    .populate("bankAccounts.bankMasterAccount", "accountHolderName bankName branchName accountNumberLast4 ifscCode upiId merchantQrPosId accountType approved isActive");

exports.getStoreIntegrations = async (_req, res) => {
  try {
    const stores = await populateStoreForIntegration(
      Store.find({
        status: "ACTIVE",
        $or: [
          { erpIntegrationEnabled: true },
          { erpIntegrationEnabled: { $exists: false } },
        ],
      })
    ).sort({ storeName: 1 });
    const integratedStores = stores.map((store) => {
      const result = store.toObject();
      result.bankAccounts = result.bankAccounts.filter((assignment) =>
        assignment.bankMasterAccount?.approved && assignment.bankMasterAccount?.isActive
      );
      return result;
    });
    return res.status(200).json({ success: true, stores: integratedStores });
  } catch (error) {
    console.error("Get store integrations error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch integrated store data" });
  }
};

exports.getStores = async (req, res) => {
  try {
    const stores = await Store.find(getStoreAccessFilter(req.storeUser))
      .populate("managerAssignment.user", "userId name designation mobile email role department status")
      .populate("ownerUsers", "userId name email role status")
      .populate("managerAssignment.employee", "employeeId name designation mobile email status")
      .populate("cashier", "employeeId name designation mobile status")
      .populate("employeeAssignments", "employeeId name designation status")
      .populate("employeeAssignmentDetails.employee", "employeeId name designation mobile joiningDate status")
      .populate("employeeAssignmentHistory.employee", "employeeId name designation")
      .populate("cashierAssignment.primary", "employeeId name designation mobile status")
      .populate("cashierAssignment.alternate", "employeeId name designation mobile status")
      .populate("cashierAssignment.primaryUser", "userId name designation mobile status")
      .populate("cashierAssignment.alternateUser", "userId name designation mobile status")
      .populate("cashierAssignmentHistory.assignment.primary", "employeeId name")
      .populate("cashierAssignmentHistory.assignment.alternate", "employeeId name")
      .populate("cashierAssignmentHistory.assignment.primaryUser", "userId name")
      .populate("cashierAssignmentHistory.assignment.alternateUser", "userId name")
      .populate("bankAccounts.bankMasterAccount", "accountHolderName bankName branchName accountNumberLast4 ifscCode upiId merchantQrPosId accountType approved isActive")
      .sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      stores: stores.map((store) => sanitizeStoreForUser(store, req.storeUser)),
    });
  } catch (error) {
    console.error("Get stores error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch stores" });
  }
};

exports.getStoreOptions = getStoreOptions;

exports.getStoreById = async (req, res) => {
  try {
    const store = await Store.findOne({ _id: req.params.id, ...getStoreAccessFilter(req.storeUser) })
      .populate("managerAssignment.user", "userId name designation mobile email role department status")
      .populate("ownerUsers", "userId name email role status")
      .populate("managerAssignment.employee", "employeeId name designation mobile email status")
      .populate("cashier", "employeeId name designation mobile status")
      .populate("employeeAssignments", "employeeId name designation status")
      .populate("employeeAssignmentDetails.employee", "employeeId name designation mobile joiningDate status")
      .populate("employeeAssignmentHistory.employee", "employeeId name designation")
      .populate("cashierAssignment.primary", "employeeId name designation mobile status")
      .populate("cashierAssignment.alternate", "employeeId name designation mobile status")
      .populate("cashierAssignment.primaryUser", "userId name designation mobile status")
      .populate("cashierAssignment.alternateUser", "userId name designation mobile status")
      .populate("cashierAssignmentHistory.assignment.primary", "employeeId name")
      .populate("cashierAssignmentHistory.assignment.alternate", "employeeId name")
      .populate("cashierAssignmentHistory.assignment.primaryUser", "userId name")
      .populate("cashierAssignmentHistory.assignment.alternateUser", "userId name")
      .populate("bankAccounts.bankMasterAccount", "accountHolderName bankName branchName accountNumberLast4 ifscCode upiId merchantQrPosId accountType approved isActive")
      .populate("managerAssignmentHistory.assignment.user", "userId name designation mobile email role department")
      .populate("managerAssignmentHistory.assignment.employee", "employeeId name designation mobile");
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });
    return res.status(200).json({ success: true, store: sanitizeStoreForUser(store, req.storeUser) });
  } catch (error) {
    console.error("Get store error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch store" });
  }
};

exports.createStore = async (req, res) => {
  try {
    const fields = pickStoreFields(req.body);
    if (!fields.storeName || !fields.storeType || !fields.address || !fields.openingTime || !fields.closingTime) {
      return res.status(400).json({
        success: false,
        message: "Store name, type, address and working hours are required",
      });
    }
    if (req.body.bankDetails !== undefined) {
      fields.bankDetails = sanitizeStoreBankDetails(req.body.bankDetails, fields.storeName);
    }

    const assignmentInputs = req.body.employeeAssignmentDetails ||
      (req.body.employeeAssignments || []).map((employee) => ({ employee }));
    const { ids: employeeIds, assignments } = await resolveEmployeeAssignments(assignmentInputs);
    const manager = await managerDetails(req.body.managerAssignment);
    const ownerUsers = await resolveStoreOwners(req.body.ownerUsers || []);
    if (manager && employeeIds.some((id) => String(id) === String(manager.employee))) {
      throw new Error("The store manager is counted separately and cannot also be added as store staff");
    }
    const conflictingStores = await ensureNoAssignmentConflict(
      employeeIds,
      null,
      req.body.transferEmployees === true
    );
    const cashier = await resolveCashierAssignment(req.body.cashierAssignment, req.body.cashier);

    const identifiers = await nextStoreNumbers();
    const store = new Store({
      ...fields,
      ...identifiers,
      employeeAssignments: [],
      employeeAssignmentDetails: [],
      cashier: null,
      managerAssignment: manager,
      ownerUsers,
      managerAssignmentHistory: manager
        ? [{ assignment: manager, effectiveFrom: manager.effectiveDate || new Date() }]
        : [],
    });
    if (req.body.tallyIntegration !== undefined) {
      store.tallyIntegration = validateTallyIntegration(req.body.tallyIntegration);
    }
    if (req.body.bankAccounts !== undefined) {
      store.bankAccounts = await sanitizeBankAccounts(req.body.bankAccounts);
    }
    applyCashierAssignment(store, cashier, false);
    await store.save();
    await recordEmployeeTransfers(conflictingStores, employeeIds, store.storeName);
    await applyEmployeeAssignments(store, assignments);
    if (manager) await syncManagerSalary(manager);
    await store.save();
    return res.status(201).json({ success: true, message: "Store created successfully", store: publicStore(store) });
  } catch (error) {
    console.error("Create store error:", error);
    return res.status(400).json({ success: false, message: error.message || "Failed to create store" });
  }
};

exports.updateStore = async (req, res) => {
  try {
    const store = await Store.findById(req.params.id)
      .select("+bankDetails.accountNumberEncrypted +bankDetails.encryptionIv +bankDetails.encryptionAuthTag");
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });

    const fields = pickStoreFields(req.body);
    if (req.body.bankDetails !== undefined) {
      fields.bankDetails = sanitizeStoreBankDetails(
        req.body.bankDetails,
        fields.storeName || store.storeName,
        store.bankDetails
      );
    } else if (fields.storeName && fields.storeName !== store.storeName) {
      store.bankDetails.forEach((details) => {
        details.branchName = fields.storeName;
      });
    }
    let assignmentData;
    let conflictingStores = [];
    if (req.body.employeeAssignmentDetails !== undefined || req.body.employeeAssignments !== undefined) {
      const assignmentInputs = req.body.employeeAssignmentDetails ||
        req.body.employeeAssignments.map((employee) => ({ employee }));
      assignmentData = await resolveEmployeeAssignments(
        assignmentInputs,
        store.employeeAssignments.map(String)
      );
      if (req.body.managerAssignment?.employee &&
          assignmentData.ids.some((id) => String(id) === String(req.body.managerAssignment.employee))) {
        throw new Error("The store manager is counted separately and cannot also be added as store staff");
      }
      conflictingStores = await ensureNoAssignmentConflict(
        assignmentData.ids,
        store._id,
        req.body.transferEmployees === true
      );
    }
    if (req.body.tallyIntegration !== undefined) {
      fields.tallyIntegration = validateTallyIntegration(req.body.tallyIntegration, store.tallyIntegration);
    }
    if (req.body.ownerUsers !== undefined) {
      store.ownerUsers = await resolveStoreOwners(req.body.ownerUsers);
    }
    if (req.body.bankAccounts !== undefined) {
      fields.bankAccounts = await sanitizeBankAccounts(req.body.bankAccounts);
    }
    let cashierData;
    if (req.body.cashierAssignment !== undefined || req.body.cashier !== undefined) {
      const cashierInput = req.body.cashierAssignment || {
        ...store.cashierAssignment?.toObject?.(),
        primary: req.body.cashier,
      };
      cashierData = await resolveCashierAssignment(cashierInput, req.body.cashier);
      applyCashierAssignment(store, cashierData, Boolean(store.cashierAssignment?.primary || store.cashierAssignment?.alternate || store.cashierAssignment?.primaryUser || store.cashierAssignment?.alternateUser));
    }
    if (req.body.managerAssignment !== undefined) {
      const manager = await managerDetails(req.body.managerAssignment);
      const previous = store.managerAssignment;
      if (
        req.storeUser?.role === "STORE_OWNER" &&
        !req.storeUser.permissions?.includes("incentive:update") &&
        JSON.stringify(previous?.incentivePolicy || {}) !== JSON.stringify(manager?.incentivePolicy || {})
      ) {
        return res.status(403).json({ success: false, message: "Incentive policy changes require separate permission" });
      }
      const changed =
        String(previous?.employee || "") !== String(manager?.employee || "") ||
        JSON.stringify(managerSnapshot(previous)) !== JSON.stringify(managerSnapshot(manager));
      if (changed) {
        await syncManagerSalary(manager);
        const currentHistory = store.managerAssignmentHistory.find((entry) => !entry.effectiveTo);
        if (currentHistory) currentHistory.effectiveTo = manager?.effectiveDate || new Date();
        if (manager) {
          store.managerAssignmentHistory.push({
            assignment: manager,
            effectiveFrom: manager.effectiveDate || new Date(),
          });
        }
        store.managerAssignment = manager;
      }
    }
    if (assignmentData) {
      await recordEmployeeTransfers(conflictingStores, assignmentData.ids, store.storeName);
      await applyEmployeeAssignments(store, assignmentData.assignments);
    }
    Object.assign(store, fields);
    await store.save();
    return res.status(200).json({
      success: true,
      message: "Store updated successfully",
      store: sanitizeStoreForUser(publicStore(store), req.storeUser),
    });
  } catch (error) {
    console.error("Update store error:", error);
    return res.status(400).json({ success: false, message: error.message || "Failed to update store" });
  }
};

exports.updateStoreStatus = async (req, res) => {
  try {
    if (!["ACTIVE", "INACTIVE"].includes(req.body.status)) {
      return res.status(400).json({ success: false, message: "Store status must be ACTIVE or INACTIVE" });
    }
    const store = await Store.findByIdAndUpdate(
      req.params.id,
      { status: req.body.status },
      { new: true, runValidators: true }
    );
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });
    return res.status(200).json({ success: true, message: "Store status updated", store });
  } catch (error) {
    console.error("Update store status error:", error);
    return res.status(500).json({ success: false, message: "Failed to update store status" });
  }
};

exports.syncStoreTally = async (req, res) => {
  try {
    const store = await Store.findById(req.params.id);
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });
    const updatedStore = await syncStoreTally(store);
    return res.status(200).json({
      success: true,
      message: "Store stock value synchronized from Tally",
      tallyIntegration: updatedStore.tallyIntegration,
    });
  } catch (error) {
    console.error("Manual store Tally sync failed:", error.code || "SYNC_ERROR");
    const store = await Store.findById(req.params.id);
    const missingConnector = !process.env.TALLY_XML_URL;
    if (store && !missingConnector && error.message !== "Tally store mapping is incomplete") {
      store.tallyIntegration.status = "SYNC_ERROR";
      store.tallyIntegration.lastAttemptedAt = new Date();
      await store.save();
    }
    return res.status(missingConnector ? 503 : 502).json({
      success: false,
      message: missingConnector
        ? "Configure TALLY_XML_URL on the backend before syncing"
        : "Tally stock sync failed; check the Tally XML connector and store mapping",
    });
  }
};
