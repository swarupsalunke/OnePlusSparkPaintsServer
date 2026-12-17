const mongoose = require("mongoose");
const FinanceTransaction = require("../../models/superadmin/financeTransactionModel");
const Order = require("../../models/superadmin/Order");
const RecoveryAccount = require("../../models/superadmin/RecoveryAccount");
const Store = require("../../models/superadmin/Store");
const User = require("../../models/superadmin/User");
const DealerProfile = require("../../models/dealer/DealerProfile");
const {
  buildAgingSummary,
  calculateInvoiceRecovery,
  getInvoiceReferences,
  isFollowUpDue,
  normalizeInvoiceReference,
} = require("../../utils/recoveryManagement");

const RECOVERY_STAFF_ROLES = [
  "SUPER_ADMIN", "DIRECTOR", "STORE_OWNER", "STORE_MANAGER", "MANAGER",
  "SALES_EXECUTIVE", "SALES_MANAGER", "ACCOUNT_MANAGER", "ACCOUNTANT",
  "STORE_EMPLOYEE", "STORE_CASHIER",
];
const HISTORY_MODES = ["CALL", "WHATSAPP", "VISIT"];
const HISTORY_STATUSES = [
  "PAYMENT_PROMISED",
  "PARTIAL_PAYMENT",
  "FOLLOW_UP_PENDING",
  "NO_RESPONSE",
  "DISPUTED",
];

const getUserId = (value) => String(value?._id || value || "");
const getStoreId = (value) => String(value?._id || value || "");
const recoveryKey = (customerId, storeId) => `${getUserId(customerId)}:${getStoreId(storeId)}`;

const getRecoveryAssignees = async (customerId, storeId, currentUserId) => {
  const ids = new Set([String(currentUserId)]);
  const store = storeId
    ? await Store.findById(storeId)
      .select("ownerUsers managerAssignment.employee managerAssignment.assistantManagerEmployee managerAssignment.alternateManagerEmployee employeeAssignmentDetails.employee cashierAssignment.primary cashierAssignment.alternate")
      .lean()
    : null;

  (store?.ownerUsers || []).forEach((id) => ids.add(String(id)));
  [
    store?.managerAssignment?.user,
    store?.managerAssignment?.assistantManagerUser,
    store?.managerAssignment?.alternateManagerUser,
  ].filter(Boolean).forEach((id) => ids.add(String(id)));
  const employeeIds = [
    store?.managerAssignment?.employee,
    store?.managerAssignment?.assistantManagerEmployee,
    store?.managerAssignment?.alternateManagerEmployee,
    ...(store?.employeeAssignmentDetails || []).map((item) => item.employee),
    store?.cashierAssignment?.primary,
    store?.cashierAssignment?.alternate,
  ].filter(Boolean);
  const assignedEmployees = employeeIds.length
    ? await User.find({ employee: { $in: employeeIds }, status: "ACTIVE" }).select("_id").lean()
    : [];
  assignedEmployees.forEach((user) => ids.add(String(user._id)));

  if (customerId) {
    const salesExecutives = await User.find({
      role: "SALES_EXECUTIVE",
      status: "ACTIVE",
      assignedDealers: customerId,
    }).select("_id").lean();
    salesExecutives.forEach((user) => ids.add(String(user._id)));
    const orderFilter = { dealer: customerId, salesExecutive: { $ne: null }, status: { $ne: "Cancelled" } };
    if (storeId) orderFilter.storeId = storeId;
    const orders = await Order.find(orderFilter)
      .select("salesExecutive")
      .sort({ orderDate: -1 })
      .limit(100)
      .lean();
    orders.forEach((order) => {
      if (order.salesExecutive) ids.add(String(order.salesExecutive));
    });
  }

  return User.find({
    _id: { $in: [...ids] },
    status: "ACTIVE",
    role: { $in: RECOVERY_STAFF_ROLES },
  }).select("name userId role").sort({ name: 1 }).lean();
};

const getRecoveryDashboard = async (req, res) => {
  try {
    const transactionFilter = {
      type: { $in: ["INVOICE", "OUTSTANDING", "PAYMENT_RECEIVED"] },
      assignedTo: { $ne: null },
    };
    if (req.allowedStoreIds) transactionFilter.storeId = { $in: req.allowedStoreIds };

    const transactions = await FinanceTransaction.find(transactionFilter)
      .populate("assignedTo", "name userId mobile role")
      .populate("storeId", "storeName")
      .sort({ date: 1 })
      .lean();

    const invoices = transactions.filter((item) =>
      ["INVOICE", "OUTSTANDING"].includes(item.type) &&
      item.assignedTo?.role === "DEALER"
    );
    const invoiceKeys = new Set(invoices
      .filter((item) => item.type === "INVOICE")
      .flatMap((item) => [item.invoice, item.transactionId]
        .filter(Boolean)
        .map((reference) => `${getUserId(item.assignedTo)}:${getStoreId(item.storeId)}:${String(reference).trim().toLowerCase()}`)));
    const normalizedInvoices = invoices.filter((item) =>
      item.type === "INVOICE" ||
      ![item.invoice, item.transactionId].filter(Boolean).some((reference) =>
        invoiceKeys.has(`${getUserId(item.assignedTo)}:${getStoreId(item.storeId)}:${String(reference).trim().toLowerCase()}`)
      )
    );
    const dealerIds = [...new Set(normalizedInvoices.map((item) => getUserId(item.assignedTo)))];
    const customers = await User.find({ _id: { $in: dealerIds } })
      .select("name userId mobile role")
      .lean();
    const customerMap = new Map(customers.map((customer) => [String(customer._id), customer]));
    const profiles = await DealerProfile.find({ dealer: { $in: dealerIds } })
      .select("dealer dealerName businessName mobileNumber")
      .lean();
    const profileMap = new Map(profiles.map((profile) => [String(profile.dealer), profile]));
    const orderFilter = {
      dealer: { $in: dealerIds },
      salesExecutive: { $ne: null },
      status: { $ne: "Cancelled" },
    };
    if (req.allowedStoreIds) orderFilter.storeId = { $in: req.allowedStoreIds };
    const orders = dealerIds.length
      ? await Order.find(orderFilter)
        .populate("salesExecutive", "name userId")
        .select("dealer storeId salesExecutive orderDate")
        .sort({ orderDate: -1 })
        .lean()
      : [];
    const executiveMap = new Map();
    orders.forEach((order) => {
      const key = recoveryKey(order.dealer, order.storeId);
      if (!executiveMap.has(key)) executiveMap.set(key, order.salesExecutive);
    });
    const assignedSalesExecutives = dealerIds.length
      ? await User.find({
        role: "SALES_EXECUTIVE",
        status: "ACTIVE",
        assignedDealers: { $in: dealerIds },
      }).select("_id name userId assignedDealers").sort({ name: 1 }).lean()
      : [];
    const assignedExecutiveMap = new Map();
    assignedSalesExecutives.forEach((executive) => {
      (executive.assignedDealers || []).forEach((dealerId) => {
        if (!assignedExecutiveMap.has(String(dealerId))) {
          assignedExecutiveMap.set(String(dealerId), executive);
        }
      });
    });
    const accountFilter = { customerId: { $in: dealerIds } };
    if (req.allowedStoreIds) accountFilter.storeId = { $in: req.allowedStoreIds };
    const accounts = dealerIds.length
      ? await RecoveryAccount.find(accountFilter)
        .populate("assignedTo", "name userId role")
        .populate("history.assignedTo", "name userId role")
        .populate("history.followedBy", "name userId role")
        .sort({ updatedAt: -1 })
        .lean()
      : [];
    const accountMap = new Map(accounts.map((account) => [
      recoveryKey(account.customerId, account.storeId),
      account,
    ]));
    const paymentRows = transactions.filter((item) =>
      item.type === "PAYMENT_RECEIVED" && item.status === "RECEIVED"
    );
    const now = new Date();
    const reportRows = normalizedInvoices.map((invoice) => {
      const customerId = getUserId(invoice.assignedTo);
      const storeId = getStoreId(invoice.storeId);
      const invoiceReference = String(invoice.invoice || invoice.transactionId || "").trim();
      const relatedPayments = paymentRows.filter((payment) =>
        getUserId(payment.assignedTo) === customerId &&
        getStoreId(payment.storeId) === storeId &&
        getInvoiceReferences(invoice).has(normalizeInvoiceReference(payment.invoice))
      );
      const recovery = calculateInvoiceRecovery(invoice, relatedPayments, now);
      const profile = profileMap.get(customerId);
      const customer = customerMap.get(customerId) || invoice.assignedTo;
      const account = accountMap.get(recoveryKey(customerId, storeId)) || null;
      const recoveryStatus = recovery.outstandingAmount <= 0
        ? "PAID"
        : account?.recoveryStatus || (recovery.overdueDays > 0 ? "OVERDUE" : "CURRENT");

      return {
        invoiceId: String(invoice._id),
        invoiceNumber: invoiceReference,
        invoiceDate: invoice.date,
        customerId,
        customerName: profile?.businessName || profile?.dealerName || customer?.name || "Unknown customer",
        customerContact: profile?.mobileNumber || customer?.mobile || "",
        storeId,
        storeName: invoice.storeId?.storeName || "Unassigned",
        salesExecutive: executiveMap.get(recoveryKey(customerId, storeId)) ||
          assignedExecutiveMap.get(customerId) || null,
        invoiceAmount: recovery.invoiceAmount,
        receivedAmount: recovery.receivedAmount,
        outstandingAmount: recovery.outstandingAmount,
        creditPeriodDays: recovery.creditPeriodDays,
        dueDate: recovery.dueDate,
        overdueDays: recovery.overdueDays,
        lastFollowUpDate: account?.lastFollowUpDate || null,
        nextFollowUpDate: account?.nextFollowUpDate || null,
        assignedTo: account?.assignedTo || null,
        recoveryStatus,
        history: account?.history || [],
        followUpAccountId: account?._id || null,
      };
    });
    const summary = buildAgingSummary(reportRows);
    const dueFollowUpMap = new Map();
    reportRows.forEach((row) => {
      if (row.outstandingAmount <= 0 || !isFollowUpDue(row.nextFollowUpDate, now)) return;
      const key = recoveryKey(row.customerId, row.storeId);
      const dueFollowUp = dueFollowUpMap.get(key) || {
        customerId: row.customerId,
        customerName: row.customerName,
        storeName: row.storeName,
        assignedTo: row.assignedTo,
        nextFollowUpDate: row.nextFollowUpDate,
        outstandingAmount: 0,
        invoiceNumbers: [],
      };
      dueFollowUp.outstandingAmount += row.outstandingAmount;
      dueFollowUp.invoiceNumbers.push(row.invoiceNumber);
      dueFollowUpMap.set(key, dueFollowUp);
    });
    const dueFollowUps = [...dueFollowUpMap.values()];

    return res.json({
      success: true,
      summary: { ...summary, invoiceCount: reportRows.length },
      aging: [
        { key: "days0To30", label: "0–30 Days", amount: summary.buckets.days0To30 },
        { key: "days31To60", label: "31–60 Days", amount: summary.buckets.days31To60 },
        { key: "days61To90", label: "61–90 Days", amount: summary.buckets.days61To90 },
        { key: "above90Days", label: "Above 90 Days", amount: summary.buckets.above90Days },
      ],
      dueFollowUps,
      invoices: reportRows,
    });
  } catch (error) {
    console.error("Get recovery dashboard error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch recovery dashboard" });
  }
};

const getRecoveryAssigneesList = async (req, res) => {
  try {
    const { customerId, storeId } = req.query;
    if (
      customerId && !mongoose.isValidObjectId(customerId) ||
      storeId && !mongoose.isValidObjectId(storeId)
    ) {
      return res.status(400).json({ success: false, message: "Invalid customer or store ID" });
    }
    const assignees = await getRecoveryAssignees(customerId, storeId, req.storeUser._id);
    return res.json({ success: true, assignees });
  } catch (error) {
    console.error("Get recovery assignees error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch recovery assignees" });
  }
};

const createRecoveryFollowUp = async (req, res) => {
  try {
    const { customerId } = req.params;
    const {
      storeId,
      invoiceNumber = "",
      mode,
      status,
      customerResponse,
      promisedPaymentAmount = 0,
      nextFollowUpDate,
      assignedTo,
    } = req.body;

    if (!mongoose.isValidObjectId(customerId) || !mongoose.isValidObjectId(storeId)) {
      return res.status(400).json({ success: false, message: "Valid customer and store are required" });
    }
    if (!HISTORY_MODES.includes(mode) || !HISTORY_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Select a valid follow-up mode and status" });
    }
    if (!String(customerResponse || "").trim() || String(customerResponse).trim().length > 2000) {
      return res.status(400).json({ success: false, message: "Customer response must be between 1 and 2000 characters" });
    }
    const promisedAmount = Number(promisedPaymentAmount);
    if (!Number.isFinite(promisedAmount) || promisedAmount < 0) {
      return res.status(400).json({ success: false, message: "Promised payment amount must be non-negative" });
    }
    if (status === "PAYMENT_PROMISED" && promisedAmount <= 0) {
      return res.status(400).json({ success: false, message: "Enter the promised payment amount" });
    }
    const nextDate = nextFollowUpDate ? new Date(nextFollowUpDate) : null;
    if (nextFollowUpDate && Number.isNaN(nextDate.getTime())) {
      return res.status(400).json({ success: false, message: "Enter a valid next follow-up date" });
    }
    const customer = await User.findOne({
      _id: customerId,
      role: "DEALER",
    }).select("_id");
    if (!customer) return res.status(404).json({ success: false, message: "Active customer not found" });
    const invoiceFilter = {
      assignedTo: customerId,
      storeId,
      type: { $in: ["INVOICE", "OUTSTANDING"] },
      status: { $nin: ["PAID", "RECEIVED"] },
    };
    if (invoiceNumber) invoiceFilter.$or = [{ invoice: invoiceNumber }, { transactionId: invoiceNumber }];
    const invoice = await FinanceTransaction.findOne(invoiceFilter).select("_id invoice transactionId amount date creditPeriodDays").lean();
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Outstanding invoice not found for this customer and store" });
    }
    const receivedPayments = await FinanceTransaction.find({
      assignedTo: customerId,
      storeId,
      type: "PAYMENT_RECEIVED",
      status: "RECEIVED",
    }).select("type status amount invoice").lean();
    const invoiceRecovery = calculateInvoiceRecovery(invoice, receivedPayments);
    if (invoiceRecovery.outstandingAmount <= 0) {
      return res.status(409).json({ success: false, message: "This invoice has no outstanding balance" });
    }
    if (promisedAmount > invoiceRecovery.outstandingAmount) {
      return res.status(400).json({ success: false, message: "Promised payment cannot exceed this invoice's outstanding balance" });
    }

    const assignees = await getRecoveryAssignees(customerId, storeId, req.storeUser._id);
    const selectedAssignee = assignees.find((user) => String(user._id) === String(assignedTo));
    if (!selectedAssignee) {
      return res.status(400).json({ success: false, message: "Select an active recovery assignee for this store" });
    }
    const followedUpAt = new Date();
    const historyEntry = {
      followedUpAt,
      invoiceNumber: String(invoiceNumber || "").trim(),
      mode,
      status,
      customerResponse: String(customerResponse).trim(),
      promisedPaymentAmount: promisedAmount,
      nextFollowUpDate: nextDate,
      assignedTo: selectedAssignee._id,
      followedBy: req.storeUser._id,
    };
    const accountFilter = { customerId, storeId };
    const update = {
      $set: {
        assignedTo: selectedAssignee._id,
        recoveryStatus: status,
        lastFollowUpDate: followedUpAt,
        nextFollowUpDate: nextDate,
      },
      $push: { history: historyEntry },
    };
    let account;
    try {
      account = await RecoveryAccount.findOneAndUpdate(accountFilter, update, {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: false,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      account = await RecoveryAccount.findOneAndUpdate(accountFilter, update, {
        new: true,
        runValidators: true,
      });
    }
    await account.populate([
      { path: "assignedTo", select: "name userId role" },
      { path: "history.assignedTo", select: "name userId role" },
      { path: "history.followedBy", select: "name userId role" },
    ]);

    return res.status(201).json({
      success: true,
      message: "Recovery follow-up added to history",
      account,
    });
  } catch (error) {
    console.error("Create recovery follow-up error:", error);
    return res.status(500).json({ success: false, message: "Failed to save recovery follow-up" });
  }
};

const updateInvoiceCreditPeriod = async (req, res) => {
  try {
    const { invoiceId } = req.params;
    if (req.body.creditPeriodDays === "" || req.body.creditPeriodDays == null) {
      return res.status(400).json({ success: false, message: "Credit period is required" });
    }
    const creditPeriodDays = Number(req.body.creditPeriodDays);
    if (!mongoose.isValidObjectId(invoiceId)) {
      return res.status(400).json({ success: false, message: "Invalid invoice ID" });
    }
    if (!Number.isInteger(creditPeriodDays) || creditPeriodDays < 0 || creditPeriodDays > 3650) {
      return res.status(400).json({ success: false, message: "Credit period must be between 0 and 3650 days" });
    }
    const invoice = await FinanceTransaction.findOneAndUpdate(
      { _id: invoiceId, type: { $in: ["INVOICE", "OUTSTANDING"] } },
      { creditPeriodDays },
      { new: true, runValidators: true }
    );
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found" });
    }
    return res.json({
      success: true,
      creditPeriodDays: invoice.creditPeriodDays,
      dueDate: new Date(new Date(invoice.date).setDate(new Date(invoice.date).getDate() + invoice.creditPeriodDays)),
    });
  } catch (error) {
    console.error("Update invoice credit period error:", error);
    return res.status(500).json({ success: false, message: "Failed to update invoice credit period" });
  }
};

module.exports = {
  createRecoveryFollowUp,
  getRecoveryAssigneesList,
  getRecoveryDashboard,
  updateInvoiceCreditPeriod,
};
