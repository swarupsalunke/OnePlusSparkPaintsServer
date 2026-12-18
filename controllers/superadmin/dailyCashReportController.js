const DailyCashReport = require("../../models/superadmin/DailyCashReport");
const Store = require("../../models/superadmin/Store");
const User = require("../../models/superadmin/User");
const Employee = require("../../models/superadmin/employeeModel");
const Order = require("../../models/superadmin/Order");
const PurchaseOrder = require("../../models/superadmin/PurchaseOrder");
const PurchaseBill = require("../../models/superadmin/PurchaseBill");
const FinanceTransaction = require("../../models/superadmin/financeTransactionModel");
const StockMovement = require("../../models/superadmin/StockMovement");
const InboundMaterial = require("../../models/superadmin/InboundMaterial");
const Commission = require("../../models/superadmin/commissionModel");
const mongoose = require("mongoose");

const authorizedCashierRoles = ["STORE_CASHIER", "STORE_MANAGER", "MANAGER"];
const reportSectionKeys = [
  "opening",
  "sales",
  "purchases",
  "payments",
  "expenses",
  "bankTransactions",
  "attendance",
  "stock",
  "returns",
  "commission",
  "customerActivity",
  "painterActivity",
  "cash",
  "tally",
  "submission",
];
const dailyTransactionTypes = [
  "CASH_SALE",
  "ONLINE_SALE",
  "CREDIT_SALE",
  "CREDIT_RECOVERY",
  "ADVANCE_RECEIVED",
  "CASH_RECEIVED_FROM_COMPANY",
  "BANK_WITHDRAWAL",
  "CASH_EXPENSE",
  "CASH_DEPOSIT",
  "CUSTOMER_REFUND",
  "SUPPLIER_PAYMENT",
  "PAINTER_CASHBACK_PAID",
  "CASH_TRANSFER_TO_COMPANY",
];
const legacyReportSectionKeys = reportSectionKeys.filter((key) =>
  !["transactions", "bankTransactions", "customerActivity", "painterActivity"].includes(key)
);
const getRequiredReportSectionKeys = (report) =>
  report.operationsVersion >= 2 ? reportSectionKeys : legacyReportSectionKeys;

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const getCarryForwardClosingAmount = (report) =>
  toNumber(report?.actualClosingCash ?? report?.closingBalance);

const getReportDayRange = (reportDate) => {
  const start = new Date(reportDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(reportDate);
  end.setHours(23, 59, 59, 999);
  return { $gte: start, $lte: end };
};

const getDailyCashReportSourceData = async (report) => {
  const store = report.storeId
    ? await Store.findById(report.storeId)
      .select("storeName tallyIntegration")
      .lean()
    : await Store.findOne({ storeName: report.storeName })
      .select("storeName tallyIntegration")
      .lean();
  if (!store) return {
    store: null,
    sales: [],
    purchaseOrders: [],
    bills: [],
    receipts: [],
    expenses: [],
    attendance: [],
    stockMovements: [],
    commissions: [],
    tally: { closingStockValue: null, valuationDate: null, godownLocation: "" },
  };

  const dateRange = getReportDayRange(report.reportDate);
  const purchaseOrdersQuery = { storeId: store._id, orderDate: dateRange, status: "Open" };
  const [sales, purchaseOrders, financeTransactions, stockMovements, commissions] = await Promise.all([
    Order.find({
      storeId: store._id,
      orderDate: dateRange,
      orderType: { $in: ["Retail Order", "Shop Order"] },
      status: { $in: ["Approved", "Processing", "Dispatched", "Delivered"] },
    })
      .populate("dealer", "name")
      .populate("items.product", "productName sku")
      .select("orderNumber orderDate dealer items totalAmount paymentStatus status")
      .lean(),
    PurchaseOrder.find(purchaseOrdersQuery)
      .populate("supplier", "supplierCompanyName")
      .populate("items.product", "productName sku")
      .select("orderNumber orderDate supplier items status")
      .lean(),
    FinanceTransaction.find({
      storeId: store._id,
      date: dateRange,
      purchaseBill: null,
    })
      .select("transactionId type date description category account amount paymentMode status invoice vendor")
      .lean(),
    store.tallyIntegration?.godownLocation
      ? StockMovement.find({
        warehouse: store.tallyIntegration.godownLocation,
        movementDate: dateRange,
      })
        .populate("product", "productName sku")
        .populate("purchaseReceipt", "grnNumber value")
        .select("movementType quantity unit warehouse movementDate reference remarks purchaseReceipt product")
        .lean()
      : Promise.resolve([]),
    Commission.find({
      branch: store.storeName,
      createdAt: dateRange,
    })
      .select("user userType branch schemeSource salesAmount commissionPercentage netPayable status createdAt")
      .lean(),
  ]);
  const bills = purchaseOrders.length
    ? await PurchaseBill.find({
      purchaseOrder: { $in: purchaseOrders.map((order) => order._id) },
      billDate: dateRange,
    })
      .populate("supplier", "supplierCompanyName")
      .populate("financeTransaction", "status paymentMode")
      .select("purchaseOrder billNumber billDate amount supplier financeTransaction")
      .lean()
    : [];
  const attendanceModel = mongoose.models.Attendance;
  const assignments = await Store.findById(store._id).select(
    "managerAssignment.employee cashierAssignment.primary cashierAssignment.alternate employeeAssignmentDetails.employee"
  ).lean();
  const assignedEmployeeIds = [
    assignments?.managerAssignment?.employee,
    assignments?.cashierAssignment?.primary,
    assignments?.cashierAssignment?.alternate,
    ...(assignments?.employeeAssignmentDetails || []).map((item) => item.employee),
  ].filter(Boolean);
  const attendance = attendanceModel && assignedEmployeeIds.length
    ? await attendanceModel.find({
      storeId: store._id,
      date: dateRange,
      employee: { $in: assignedEmployeeIds },
    })
      .populate("employee", "employeeId name designation")
      .lean()
    : [];
  const receipts = financeTransactions.filter((item) =>
    item.type === "PAYMENT_RECEIVED" &&
    item.status === "RECEIVED" &&
    item.paymentMode !== "NA"
  );
  const expenses = financeTransactions.filter((item) =>
    item.type === "PENDING_PAYMENT" &&
    item.status === "PAID" &&
    item.paymentMode !== "NA"
  );
  return {
    store,
    sales,
    purchaseOrders,
    bills,
    receipts,
    expenses,
    attendance,
    stockMovements,
    commissions,
    tally: {
      closingStockValue: store.tallyIntegration?.closingStockValue ?? null,
      valuationDate: store.tallyIntegration?.valuationDate || null,
      godownLocation: store.tallyIntegration?.godownLocation || "",
    },
  };
};

const makeSectionSourceSnapshot = (sectionKey, sources) => {
  if (sectionKey === "sales") {
    return {
      sales: sources.sales.map((item) => ({
        sourceId: item._id,
        reference: item.orderNumber,
        date: item.orderDate,
        amount: toNumber(item.totalAmount),
        customerName: item.dealer?.name || "",
        status: item.status,
      })),
    };
  }
  if (sectionKey === "purchases") {
    return {
      purchaseOrders: sources.purchaseOrders.map((item) => ({
        sourceId: item._id,
        reference: item.orderNumber,
        date: item.orderDate,
        amount: sum(item.items, (line) => toNumber(line.quantity) * toNumber(line.unitPrice)),
        vendorName: item.supplier?.supplierCompanyName || "",
      })),
      bills: sources.bills.map((item) => ({
        sourceId: item._id,
        reference: item.billNumber,
        date: item.billDate,
        amount: toNumber(item.amount),
        vendorName: item.supplier?.supplierCompanyName || "",
        paymentStatus: item.financeTransaction?.status === "PAID" && item.financeTransaction?.paymentMode !== "NA" ? "CASH_PAID" : "CREDIT",
        paidAmount: item.financeTransaction?.status === "PAID" && item.financeTransaction?.paymentMode !== "NA" ? toNumber(item.amount) : 0,
        paymentMode: item.financeTransaction?.paymentMode || "NA",
      })),
    };
  }
  if (sectionKey === "payments") {
    return {
      receipts: sources.receipts.map((item) => ({
        sourceId: item._id,
        reference: item.invoice || item.transactionId,
        date: item.date,
        amount: toNumber(item.amount),
        paymentMode: item.paymentMode,
        customerName: item.vendor || "",
        receiptNo: item.transactionId,
      })),
    };
  }
  if (sectionKey === "expenses") {
    return {
      expenses: sources.expenses.map((item) => ({
        sourceId: item._id,
        reference: item.invoice || item.transactionId,
        date: item.date,
        amount: toNumber(item.amount),
        paymentMode: item.paymentMode,
        payee: item.vendor || "",
        expenseHead: item.category || item.description,
      })),
    };
  }
  if (sectionKey === "attendance") {
    return {
      attendance: sources.attendance.map((item) => ({
        sourceId: item._id,
        reference: item.employee?.employeeId || item.employee?.name || "",
        date: item.date,
        amount: 0,
        status: item.status,
        employeeName: item.employee?.name || "",
      })),
    };
  }
  if (sectionKey === "stock") {
    return {
      stockMovements: sources.stockMovements.map((item) => ({
        sourceId: item._id,
        reference: item.reference || item.purchaseReceipt?.grnNumber || "",
        date: item.movementDate,
        amount: toNumber(item.purchaseReceipt?.value),
        movementType: item.movementType,
        quantity: toNumber(item.quantity),
        unit: item.unit,
        productName: item.product?.productName || "",
        warehouse: item.warehouse,
      })),
    };
  }
  if (sectionKey === "commission") {
    return {
      commissions: sources.commissions.map((item) => ({
        sourceId: item._id,
        reference: item.schemeSource || item.user,
        date: item.createdAt,
        amount: toNumber(item.netPayable),
        payee: item.user,
        status: item.status,
      })),
    };
  }
  return {};
};

const getDailyCashReportSources = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id).lean();
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    const sources = await getDailyCashReportSourceData(report);
    return res.json({ success: true, sources });
  } catch (error) {
    console.error("Get daily report sources error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch linked ERP data" });
  }
};

const saveDailyCashReportSection = async (req, res) => {
  try {
    const { id, sectionKey } = req.params;
    const { data } = req.body;
    if (!reportSectionKeys.includes(sectionKey) || !data || typeof data !== "object" || Array.isArray(data)) {
      return res.status(400).json({ success: false, message: "A valid report section and section data are required" });
    }

    const report = await DailyCashReport.findById(id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved reports are locked and cannot be changed" });
    }
    if (["VERIFIED", "REJECTED"].includes(report.status)) report.status = "SUBMITTED";

    const sources = await getDailyCashReportSourceData(report.toObject());
    const sourceSnapshot = makeSectionSourceSnapshot(sectionKey, sources);
    const sectionData = { ...(report.sectionData || {}) };
    const previousData = sectionData[sectionKey] || null;
    const nextData = { ...data, sourceSnapshot };
    const manualRows = Array.isArray(data.manualRows) ? data.manualRows : [];
    if (manualRows.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
      return res.status(400).json({ success: false, message: "Manual entries must be valid row objects" });
    }
    if (manualRows.some((item) =>
      ["amount", "paidAmount", "quantity", "value"].some((field) =>
        item[field] !== undefined && item[field] !== "" &&
        (!Number.isFinite(Number(item[field])) || Number(item[field]) < 0)
      )
    )) {
      return res.status(400).json({ success: false, message: "Manual row amounts and quantities must be non-negative numbers" });
    }
    const allowedPaymentModes = ["CASH", "UPI", "CARD", "NET_BANKING", "CHEQUE", "OTHER"];
    if (manualRows.some((item) => {
      const mode = item.paymentMode || item.refundMode;
      if (!mode) return false;
      const allowedModes = sectionKey === "sales" ? [...allowedPaymentModes, "CREDIT"] : allowedPaymentModes;
      return !allowedModes.includes(String(mode).toUpperCase());
    })) {
      return res.status(400).json({ success: false, message: "Select a valid payment mode for every transaction" });
    }
    if (sectionKey === "attendance" && manualRows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Attendance is read-only; use Attendance Management correction approval",
      });
    }
    if (sectionKey === "attendance" && manualRows.some((item) =>
      !["PRESENT", "ABSENT", "HALF_DAY", "LEAVE", "WEEKLY_OFF"].includes(item.status)
    )) {
      return res.status(400).json({ success: false, message: "Select a valid attendance status for every employee" });
    }
    if (sectionKey === "stock" && manualRows.some((item) =>
      !["INWARD", "OUTWARD", "TRANSFER", "DAMAGE", "CLOSING"].includes(item.movementType)
    )) {
      return res.status(400).json({ success: false, message: "Select a valid stock movement type for every entry" });
    }
    const linkedReferences = Object.values(sourceSnapshot).flat().map((item) =>
      String(item.reference || "").trim().toLowerCase()
    ).filter(Boolean);
    linkedReferences.push(
      ...(report.transactions || []).flatMap((transaction) =>
        [transaction.invoiceNumber, transaction.bankReferenceNumber]
          .map((value) => String(value || "").trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const duplicateManual = manualRows.some((item) =>
      [item.invoiceNo, item.billNo, item.referenceNo, item.receiptNo]
        .some((value) => value && linkedReferences.includes(String(value).trim().toLowerCase()))
    );
    if (duplicateManual) {
      return res.status(409).json({
        success: false,
        message: "A manual row duplicates an ERP-linked invoice, bill or receipt. Remove the duplicate row.",
      });
    }

    const requiredFields = {
      sales: ["invoiceNo", "amount", "paymentMode"],
      purchases: ["billNo", "vendorName", "amount"],
      payments: ["amount", "paymentMode"],
      expenses: ["expenseHead", "amount", "paymentMode"],
      bankTransactions: ["transactionType", "amount", "referenceNo"],
      attendance: ["employeeName", "status"],
      stock: ["productName", "movementType", "quantity", "unit"],
      returns: ["invoiceNo", "amount", "refundMode"],
      commission: ["payee", "amount"],
      customerActivity: ["activityType", "customerName", "comments"],
      painterActivity: ["activityType", "painterName", "activityDetails"],
    }[sectionKey] || [];
    const completeManualRows = manualRows.length > 0 && manualRows.every((item) =>
      requiredFields.every((field) => item[field] !== undefined && String(item[field]).trim() !== "")
    ) && (sectionKey !== "payments" || manualRows.every((item) =>
      [item.receiptNo, item.invoiceNo, item.referenceNo].some((value) => String(value || "").trim())
    ));
    const hasSources = sectionKey === "purchases"
      ? (sourceSnapshot.bills || []).length > 0
      : Object.values(sourceSnapshot).some((items) => items.length > 0);
    if (manualRows.length || hasSources ||
      sectionKey === "attendance" && Array.isArray(data.advanceSalary) && data.advanceSalary.length) {
      nextData.noActivity = false;
    }
    if (["customerActivity", "painterActivity"].includes(sectionKey) && manualRows.length) {
      const allowedTypes = sectionKey === "customerActivity"
        ? ["ENQUIRY", "QUOTATION", "ORDER", "FOLLOW_UP", "SITE_VISIT"]
        : ["NEW_REGISTRATION", "PAINTER_VISIT", "SPARK_CLUB"];
      if (manualRows.some((item) => !allowedTypes.includes(item.activityType))) {
        return res.status(400).json({ success: false, message: "Select a valid activity type for every activity entry" });
      }
    }
    if (sectionKey === "bankTransactions" && manualRows.some((item) =>
      !["DEPOSIT", "WITHDRAWAL"].includes(item.transactionType)
    )) {
      return res.status(400).json({ success: false, message: "Bank transaction must be a deposit or withdrawal" });
    }
    let complete = Boolean(nextData.noActivity === true && !manualRows.length && !hasSources) ||
      completeManualRows ||
      (!manualRows.length && hasSources);
    if (sectionKey === "opening") {
      const hasDailyTasks = typeof data.dailyTasks === "string" && data.dailyTasks.trim();
      nextData.noDailyTasks = data.noDailyTasks === true && !hasDailyTasks;
      complete = Boolean(
        report.reportDate &&
        report.reportTime &&
        report.storeName &&
        report.cashierName &&
        Boolean(report.openingPhoto?.fileUrl) &&
        (hasDailyTasks || nextData.noDailyTasks)
      );
    } else if (sectionKey === "cash") {
      const actualCash = Number(data.actualClosingCash);
      const closingDifference = actualCash - toNumber(report.closingBalance);
      const cashDifferenceReason = String(data.cashDifferenceReason || "").trim();
      complete = data.actualClosingCash !== "" && data.actualClosingCash != null &&
        Number.isFinite(actualCash) && actualCash >= 0 &&
        /^\d{2}:\d{2}$/.test(data.actualClosingTime || "") &&
        Boolean(report.closingPhoto?.fileUrl) &&
        (closingDifference >= 0 || Boolean(cashDifferenceReason));
      if (complete) {
        report.actualClosingCash = actualCash;
        report.actualClosingTime = data.actualClosingTime;
        report.closingDifference = Number(closingDifference.toFixed(2));
        report.cashDifferenceReason = cashDifferenceReason;
      }
    } else if (sectionKey === "tally") {
      const hasManualValue = data.manualValue !== "" && data.manualValue != null &&
        Number.isFinite(Number(data.manualValue)) && Number(data.manualValue) >= 0;
      complete = data.noTally === true || hasManualValue || sources.tally?.closingStockValue != null;
      report.tallyClosingStockAmount = sources.tally?.closingStockValue ??
        (hasManualValue ? Number(data.manualValue) : null);
      report.tallyValuationDate = sources.tally?.valuationDate || null;
    } else if (sectionKey === "submission") {
      const hasRemarks = ["remarks", "issues", "pendingWork", "tomorrowPlan"]
        .some((field) => typeof data[field] === "string" && data[field].trim());
      nextData.noRemarks = data.noRemarks === true && !hasRemarks;
      complete = hasRemarks || nextData.noRemarks;
      report.remarks = ["remarks", "issues", "pendingWork", "tomorrowPlan"]
        .map((field) => typeof data[field] === "string" ? data[field].trim() : "")
        .filter(Boolean)
        .join("\n");
    }

    if (sectionKey === "sales") {
      const manualSales = manualRows.reduce((total, item) => total + toNumber(item.amount), 0);
      const linkedSales = sum(sourceSnapshot.sales || [], (item) => toNumber(item.amount));
      report.netSales = Math.max(0, manualSales + linkedSales - toNumber(report.totalSalesReturn));
    }
    if (sectionKey === "payments") {
      report.receipts = manualRows.map((item) => ({
        classification: item.classification || "TODAYS_SALE",
        customerName: item.customerName || "",
        receiptNo: item.receiptNo || "",
        referenceNo: item.referenceNo || "",
        invoiceNo: item.invoiceNo || "",
        amount: toNumber(item.amount),
        paymentMode: item.paymentMode || "CASH",
        remarks: item.remarks || "",
      }));
    } else if (sectionKey === "expenses") {
      report.expenses = manualRows.map((item) => ({
        expenseHead: item.expenseHead || "",
        payee: item.payee || "",
        amount: toNumber(item.amount),
        paymentMode: item.paymentMode || "CASH",
        billAttachment: item.billAttachment || "",
        remarks: item.remarks || "",
      }));
    } else if (sectionKey === "bankTransactions") {
      report.cashTransfersOut = manualRows
        .filter((item) => item.transactionType === "DEPOSIT")
        .map((item) => ({
          to: item.bankName || "Bank deposit",
          amount: toNumber(item.amount),
          referenceNo: item.referenceNo || "",
          remarks: item.remarks || "",
        }));
      report.cashTransfersIn = manualRows
        .filter((item) => item.transactionType === "WITHDRAWAL")
        .map((item) => ({
          from: item.bankName || "Bank withdrawal",
          amount: toNumber(item.amount),
          referenceNo: item.referenceNo || "",
          remarks: item.remarks || "",
        }));
    } else if (sectionKey === "purchases") {
      report.purchaseBills = manualRows.map((item) => ({
        vendorName: item.vendorName || "",
        billNo: item.billNo || "",
        amount: toNumber(item.amount),
        paymentStatus: item.paymentStatus || "CREDIT",
        paidAmount: toNumber(item.paidAmount),
        paymentMode: item.paymentMode || "CASH",
        attachment: item.attachment || "",
      }));
    } else if (sectionKey === "returns") {
      report.salesReturns = manualRows.map((item) => ({
        returnNo: item.returnNo || "",
        invoiceNo: item.invoiceNo || "",
        customerName: item.customerName || "",
        amount: toNumber(item.amount),
        refundMode: item.refundMode || "CASH",
        referenceNo: item.referenceNo || "",
        remarks: item.remarks || "",
      }));
    } else if (sectionKey === "attendance") {
      if (Array.isArray(data.advanceSalary)) {
        if (data.advanceSalary.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
          return res.status(400).json({ success: false, message: "Salary advances must be valid row objects" });
        }
        const completeSalaryRows = data.advanceSalary.every((item) =>
          mongoose.isValidObjectId(item.employeeId) &&
          item.amount !== "" &&
          item.amount != null &&
          Number.isFinite(Number(item.amount)) &&
          Number(item.amount) >= 0
        );
        if (!data.advanceSalary.length) {
          report.advanceSalary = [];
        } else if (completeSalaryRows) {
          const employees = await resolveAdvanceEmployees(data.advanceSalary);
          if (employees.error) return res.status(400).json({ success: false, message: employees.error });
          report.advanceSalary = employees.advanceSalary;
          complete = complete || data.advanceSalary.length > 0;
        } else {
          report.advanceSalary = [];
          complete = false;
        }
      }
    }

    sectionData[sectionKey] = nextData;
    report.sectionData = sectionData;
    const progress = (report.sectionProgress || []).filter((item) => item.key !== sectionKey);
    progress.push({
      key: sectionKey,
      status: complete ? "COMPLETE" : "PENDING",
      updatedBy: req.user.userId,
      updatedAt: new Date(),
    });
    report.sectionProgress = progress;

    const sectionReferences = [];
    Object.entries(sourceSnapshot).forEach(([sourceType, items]) => {
      items.forEach((item) => {
        if (!mongoose.isValidObjectId(item.sourceId)) return;
        sectionReferences.push({
          sectionKey,
          sourceType,
          sourceId: item.sourceId,
          reference: item.reference || "",
          amount: toNumber(item.amount),
          date: item.date || null,
        });
      });
    });
    report.sourceRecords = [
      ...(report.sourceRecords || []).filter((item) => item.sectionKey !== sectionKey),
      ...sectionReferences,
    ];
    report.sectionAudit = [
      ...(report.sectionAudit || []).slice(-199),
      {
        sectionKey,
        changedBy: req.user.userId,
        changedAt: new Date(),
        previousData,
        nextData: data,
      },
    ];
    const calculatedTotals = calculateReportTotals(report.toObject());
    Object.assign(report, calculatedTotals);
    await report.save();
    return res.json({ success: true, report });
  } catch (error) {
    console.error("Save daily report section error:", error);
    return res.status(500).json({ success: false, message: "Failed to save report section", error: error.message });
  }
};

const submitDailyCashReport = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved reports are locked and cannot be changed" });
    }
    const completeSections = new Set(
      (report.sectionProgress || []).filter((section) => section.status === "COMPLETE").map((section) => section.key)
    );
    const pending = getRequiredReportSectionKeys(report).filter((key) => !completeSections.has(key));
    if (pending.length) {
      return res.status(400).json({
        success: false,
        message: "Complete all report sections before submission",
        pendingSections: pending,
      });
    }
    const previousStatus = report.status;
    report.status = "SUBMITTED";
    report.submittedBy = req.user.userId;
    report.submittedAt = new Date();
    report.sectionAudit.push({
      sectionKey: "submission",
      changedBy: req.user.userId,
      changedAt: new Date(),
      previousData: { status: previousStatus },
      nextData: { status: "SUBMITTED" },
    });
    await report.save();
    return res.json({ success: true, report });
  } catch (error) {
    console.error("Submit daily report error:", error);
    return res.status(500).json({ success: false, message: "Failed to submit daily report" });
  }
};

const verifyDailyCashReport = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status !== "SUBMITTED") {
      return res.status(409).json({ success: false, message: "Only submitted reports can be verified" });
    }
    if (!["APPROVED", "NOT_REQUIRED"].includes(report.openingBalanceStatus)) {
      return res.status(409).json({ success: false, message: "Opening cash must be approved before report verification" });
    }
    if (getRequiredReportSectionKeys(report).some((key) =>
      !report.sectionProgress.some((section) => section.key === key && section.status === "COMPLETE")
    )) {
      return res.status(400).json({ success: false, message: "All report sections must be complete before verification" });
    }
    if (report.closingDifference < 0 && !report.cashDifferenceReason?.trim()) {
      return res.status(409).json({
        success: false,
        message: "A manager explanation is required for a cash shortage before verification",
      });
    }

    report.status = "VERIFIED";
    report.verifiedBy = req.user.userId;
    report.verifiedAt = new Date();
    report.sectionAudit.push({
      sectionKey: "verification",
      changedBy: req.user.userId,
      changedAt: new Date(),
      previousData: { status: "SUBMITTED" },
      nextData: { status: "VERIFIED" },
    });
    await report.save();
    return res.json({ success: true, message: "Daily report verified successfully", report });
  } catch (error) {
    console.error("Verify daily report error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify daily report" });
  }
};

const sum = (items, callback) => {
  return (items || []).reduce(
    (total, item) => total + callback(item),
    0
  );
};

const isCash = (mode) => {
  return !mode || String(mode).toUpperCase() === "CASH";
};

const isDigital = (mode) =>
  ["UPI", "CARD", "NET_BANKING", "OTHER"].includes(String(mode || "").toUpperCase());

const getDailyTransactionCashEffect = (transaction) => {
  if (
    !transaction ||
    transaction.approvalStatus === "REJECTED" ||
    String(transaction.paymentMode || "").toUpperCase() !== "CASH"
  ) return 0;
  const amount = toNumber(transaction.amount);
  if ([
    "CASH_SALE",
    "CREDIT_RECOVERY",
    "ADVANCE_RECEIVED",
    "CASH_RECEIVED_FROM_COMPANY",
    "BANK_WITHDRAWAL",
  ].includes(transaction.transactionType)) return amount;
  if ([
    "CASH_EXPENSE",
    "CASH_DEPOSIT",
    "CUSTOMER_REFUND",
    "SUPPLIER_PAYMENT",
    "PAINTER_CASHBACK_PAID",
    "CASH_TRANSFER_TO_COMPANY",
  ].includes(transaction.transactionType)) return -amount;
  return 0;
};

const getTransactionReferenceKeys = (transaction) =>
  [transaction.invoiceNumber, transaction.bankReferenceNumber]
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);

const getDailyReportReferenceKeys = (report, sources) => {
  const values = [
    ...(sources.sales || []).map((item) => item.orderNumber),
    ...(sources.receipts || []).flatMap((item) => [item.transactionId, item.invoice]),
    ...(sources.expenses || []).flatMap((item) => [item.transactionId, item.invoice]),
    ...(report.sourceRecords || []).map((item) => item.reference),
    ...Object.values(report.sectionData || {}).flatMap((section) =>
      (section?.manualRows || []).flatMap((item) => [
        item.invoiceNo, item.billNo, item.receiptNo, item.referenceNo,
      ])
    ),
    ...(report.transactions || []).flatMap((transaction) =>
      [transaction.invoiceNumber, transaction.bankReferenceNumber]
    ),
  ];
  return new Set(values.map((value) => String(value || "").trim().toLowerCase()).filter(Boolean));
};

const refreshDailyReportTotals = (report) => {
  const calculatedTotals = calculateReportTotals(report.toObject());
  Object.assign(report, calculatedTotals);
  if (report.actualClosingCash != null) {
    report.closingDifference = Number(
      (report.actualClosingCash - toNumber(report.closingBalance)).toFixed(2)
    );
  }
};

const listDailyReportTransactions = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id).select("storeName transactions");
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    return res.json({
      success: true,
      storeName: report.storeName,
      transactions: report.transactions,
    });
  } catch (error) {
    console.error("List daily report transactions error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch daily transactions" });
  }
};

const createDailyReportTransaction = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved reports are locked" });
    }

    const {
      transactionDate,
      transactionType,
      counterpartyName,
      invoiceNumber,
      amount,
      paymentMode,
      bankReferenceNumber,
      description,
      supportingDocument,
    } = req.body;
    const parsedDate = new Date(transactionDate);
    const parsedAmount = Number(amount);
    const normalizedType = String(transactionType || "").toUpperCase();
    const normalizedMode = String(paymentMode || "").toUpperCase();
    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toDateString() !== new Date(report.reportDate).toDateString() ||
      !dailyTransactionTypes.includes(normalizedType) ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0 ||
      !["CASH", "UPI", "CARD", "NET_BANKING", "CHEQUE", "OTHER", "CREDIT"].includes(normalizedMode)
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid transaction date, type, positive amount and payment mode for this report date",
      });
    }
    if (normalizedType === "CASH_SALE" && normalizedMode !== "CASH") {
      return res.status(400).json({ success: false, message: "Cash sales must use CASH payment mode" });
    }
    if (normalizedType === "ONLINE_SALE" && !isDigital(normalizedMode)) {
      return res.status(400).json({ success: false, message: "Online sales must use a digital payment mode" });
    }
    if (normalizedType === "CREDIT_SALE" && normalizedMode !== "CREDIT") {
      return res.status(400).json({ success: false, message: "Credit sales must use CREDIT payment mode" });
    }
    if (normalizedMode === "CREDIT" && normalizedType !== "CREDIT_SALE") {
      return res.status(400).json({ success: false, message: "CREDIT mode is only valid for a credit sale" });
    }
    if (["CASH_SALE", "ONLINE_SALE", "CREDIT_SALE", "CREDIT_RECOVERY"].includes(normalizedType) && !String(invoiceNumber || "").trim()) {
      return res.status(400).json({ success: false, message: "Invoice or receipt number is required for sales and recovery" });
    }
    if (!String(invoiceNumber || "").trim() && !String(bankReferenceNumber || "").trim()) {
      return res.status(400).json({ success: false, message: "Invoice, voucher or bank reference number is required" });
    }
    if (["UPI", "CARD", "NET_BANKING", "OTHER", "CHEQUE"].includes(normalizedMode) && !String(bankReferenceNumber || "").trim()) {
      return res.status(400).json({ success: false, message: "Bank / UPI reference number is required for digital payments" });
    }
    if (!String(description || "").trim()) {
      return res.status(400).json({ success: false, message: "Transaction description is required" });
    }

    const sources = await getDailyCashReportSourceData(report.toObject());
    const referenceKeys = getDailyReportReferenceKeys(report.toObject(), sources);
    const transaction = {
      transactionId: `TXN-${parsedDate.getTime()}-${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`,
      transactionDate: parsedDate,
      transactionType: normalizedType,
      counterpartyName: String(counterpartyName || "").trim(),
      invoiceNumber: String(invoiceNumber || "").trim(),
      amount: parsedAmount,
      paymentMode: normalizedMode,
      bankReferenceNumber: String(bankReferenceNumber || "").trim(),
      description: String(description || "").trim(),
      supportingDocument: {
        fileName: supportingDocument?.fileName || "",
        fileUrl: supportingDocument?.fileUrl || "",
        publicId: supportingDocument?.publicId || "",
      },
      sourceType: "",
      sourceId: null,
      createdBy: req.user.userId,
      approvalStatus: "PENDING",
    };
    const duplicateReferences = getTransactionReferenceKeys(transaction)
      .filter((reference) => referenceKeys.has(reference));
    if (duplicateReferences.length) {
      return res.status(409).json({
        success: false,
        message: "This transaction reference already exists in ERP data or another report entry. Do not enter it again.",
      });
    }
    const transactionDocument = report.transactions.create(transaction);
    report.transactions.push(transactionDocument);
    const progress = (report.sectionProgress || []).filter((item) => item.key !== "transactions");
    progress.push({
      key: "transactions",
      status: "COMPLETE",
      updatedBy: req.user.userId,
      updatedAt: new Date(),
    });
    report.sectionProgress = progress;
    if (["VERIFIED", "REJECTED"].includes(report.status)) report.status = "SUBMITTED";
    refreshDailyReportTotals(report);
    await report.save();
    return res.status(201).json({
      success: true,
      message: "Transaction recorded successfully",
      transaction: transactionDocument,
      report,
    });
  } catch (error) {
    console.error("Create daily report transaction error:", error);
    return res.status(500).json({ success: false, message: "Failed to create daily transaction", error: error.message });
  }
};

const updateDailyReportTransaction = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") return res.status(409).json({ success: false, message: "Approved reports are locked" });
    const transaction = report.transactions.id(req.params.transactionId);
    if (!transaction) return res.status(404).json({ success: false, message: "Transaction not found" });
    if (transaction.approvalStatus === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved transactions cannot be edited" });
    }

    const updatedDate = req.body.transactionDate === undefined
      ? transaction.transactionDate
      : new Date(req.body.transactionDate);
    const updatedType = String(req.body.transactionType ?? transaction.transactionType).toUpperCase();
    const updatedMode = String(req.body.paymentMode ?? transaction.paymentMode).toUpperCase();
    const updatedAmount = Number(req.body.amount ?? transaction.amount);
    if (
      Number.isNaN(updatedDate.getTime()) ||
      updatedDate.toDateString() !== new Date(report.reportDate).toDateString() ||
      !dailyTransactionTypes.includes(updatedType) ||
      !Number.isFinite(updatedAmount) ||
      updatedAmount <= 0 ||
      !["CASH", "UPI", "CARD", "NET_BANKING", "CHEQUE", "OTHER", "CREDIT"].includes(updatedMode)
    ) {
      return res.status(400).json({ success: false, message: "Enter valid transaction details for this report date" });
    }
    if (
      (updatedType === "CASH_SALE" && updatedMode !== "CASH") ||
      (updatedType === "ONLINE_SALE" && !isDigital(updatedMode)) ||
      (updatedType === "CREDIT_SALE" && updatedMode !== "CREDIT") ||
      (updatedMode === "CREDIT" && updatedType !== "CREDIT_SALE")
    ) {
      return res.status(400).json({ success: false, message: "Payment mode does not match the transaction type" });
    }
    const updatedInvoice = String(req.body.invoiceNumber ?? transaction.invoiceNumber ?? "").trim();
    const updatedBankReference = String(req.body.bankReferenceNumber ?? transaction.bankReferenceNumber ?? "").trim();
    if (!updatedInvoice && !updatedBankReference) {
      return res.status(400).json({ success: false, message: "Invoice, voucher or bank reference number is required" });
    }
    if (["CASH_SALE", "ONLINE_SALE", "CREDIT_SALE", "CREDIT_RECOVERY"].includes(updatedType) && !updatedInvoice) {
      return res.status(400).json({ success: false, message: "Invoice or receipt number is required for sales and recovery" });
    }
    if (["UPI", "CARD", "NET_BANKING", "OTHER", "CHEQUE"].includes(updatedMode) && !updatedBankReference) {
      return res.status(400).json({ success: false, message: "Bank / UPI reference number is required for digital payments" });
    }
    const updatedDescription = String(req.body.description ?? transaction.description ?? "").trim();
    if (!updatedDescription) {
      return res.status(400).json({ success: false, message: "Transaction description is required" });
    }
    const sources = await getDailyCashReportSourceData(report.toObject());
    const otherReportData = report.toObject();
    otherReportData.transactions = (otherReportData.transactions || []).filter(
      (item) => String(item._id) !== String(transaction._id)
    );
    const existingReferences = getDailyReportReferenceKeys(otherReportData, sources);
    if (getTransactionReferenceKeys({
      invoiceNumber: updatedInvoice,
      bankReferenceNumber: updatedBankReference,
    }).some((reference) => existingReferences.has(reference))) {
      return res.status(409).json({ success: false, message: "This transaction reference is already recorded" });
    }
    if (req.body.counterpartyName !== undefined) transaction.counterpartyName = String(req.body.counterpartyName).trim();
    transaction.invoiceNumber = updatedInvoice;
    transaction.bankReferenceNumber = updatedBankReference;
    transaction.description = updatedDescription;
    if (req.body.supportingDocument !== undefined) {
      transaction.supportingDocument = {
        fileName: req.body.supportingDocument?.fileName || "",
        fileUrl: req.body.supportingDocument?.fileUrl || "",
        publicId: req.body.supportingDocument?.publicId || "",
      };
    }
    transaction.transactionDate = updatedDate;
    transaction.transactionType = updatedType;
    transaction.paymentMode = updatedMode;
    transaction.amount = updatedAmount;
    transaction.approvalStatus = "PENDING";
    transaction.approvedBy = null;
    transaction.approvedAt = null;
    transaction.rejectionReason = "";
    refreshDailyReportTotals(report);
    await report.save();
    return res.json({ success: true, transaction, report });
  } catch (error) {
    console.error("Update daily report transaction error:", error);
    return res.status(500).json({ success: false, message: "Failed to update daily transaction", error: error.message });
  }
};

const deleteDailyReportTransaction = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") return res.status(409).json({ success: false, message: "Approved reports are locked" });
    const transaction = report.transactions.id(req.params.transactionId);
    if (!transaction) return res.status(404).json({ success: false, message: "Transaction not found" });
    if (transaction.approvalStatus === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved transactions cannot be deleted" });
    }
    transaction.deleteOne();
    if (!report.transactions.length) {
      report.sectionProgress = [
        ...(report.sectionProgress || []).filter((item) => item.key !== "transactions"),
        {
          key: "transactions",
          status: "PENDING",
          updatedBy: req.user.userId,
          updatedAt: new Date(),
        },
      ];
    }
    refreshDailyReportTotals(report);
    await report.save();
    return res.json({ success: true, message: "Transaction deleted", report });
  } catch (error) {
    console.error("Delete daily report transaction error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete daily transaction" });
  }
};

const reviewDailyReportTransaction = async (req, res) => {
  try {
    const report = await DailyCashReport.findById(req.params.id);
    if (!report) return res.status(404).json({ success: false, message: "Daily cash report not found" });
    if (report.status === "APPROVED") return res.status(409).json({ success: false, message: "Approved reports are locked" });
    const transaction = report.transactions.id(req.params.transactionId);
    if (!transaction) return res.status(404).json({ success: false, message: "Transaction not found" });
    const approvalStatus = String(req.body.approvalStatus || "").toUpperCase();
    if (!["APPROVED", "REJECTED"].includes(approvalStatus)) {
      return res.status(400).json({ success: false, message: "Select APPROVED or REJECTED" });
    }
    if (approvalStatus === "REJECTED" && !String(req.body.rejectionReason || "").trim()) {
      return res.status(400).json({ success: false, message: "A rejection reason is required" });
    }
    transaction.approvalStatus = approvalStatus;
    transaction.approvedBy = approvalStatus === "APPROVED" ? req.user.userId : null;
    transaction.approvedAt = approvalStatus === "APPROVED" ? new Date() : null;
    transaction.rejectionReason = approvalStatus === "REJECTED" ? String(req.body.rejectionReason).trim() : "";
    refreshDailyReportTotals(report);
    await report.save();
    return res.json({ success: true, transaction, report });
  } catch (error) {
    console.error("Review daily report transaction error:", error);
    return res.status(500).json({ success: false, message: "Failed to review daily transaction" });
  }
};

const getDigitalTotal = (collections = {}) => {
  return (
    toNumber(collections.upi) +
    toNumber(collections.card) +
    toNumber(collections.netBanking) +
    toNumber(collections.other)
  );
};

// ==========================================
// PURCHASE PAYMENT CALCULATION
// ==========================================

const getPurchasePaidAmount = (item) => {
  const paymentStatus = String(
    item.paymentStatus || "CREDIT"
  ).toUpperCase();

  if (paymentStatus === "CASH_PAID") {
    return toNumber(item.amount);
  }

  if (paymentStatus === "PARTIAL") {
    return toNumber(item.paidAmount);
  }

  return 0;
};

// ==========================================
// CALCULATE REPORT TOTALS
// ==========================================

const calculateReportTotals = (data) => {
  const collections = data.collections || {};
  const linkedReceipts =
    data.sectionData?.payments?.sourceSnapshot?.receipts || [];
  const receipts = [...(data.receipts || []), ...linkedReceipts];
  const salesRows = data.sectionData?.sales?.manualRows || [];
  const tracksManualSalesByMode = salesRows.some((item) => item.paymentMode);
  const cashSalesForClosing = tracksManualSalesByMode
    ? sum(salesRows.filter((item) => isCash(item.paymentMode)), (item) => toNumber(item.amount))
    : 0;
  const transactionCashFlow = sum(
    data.transactions || [],
    (item) => getDailyTransactionCashEffect(item)
  );

  // RECEIPTS

  const totalCashReceipts = receipts.length
    ? sum(
      receipts.filter((item) => isCash(item.paymentMode)),
      (item) => toNumber(item.amount)
    )
    : toNumber(collections.cash);

  const totalDigitalReceipts = receipts.length
    ? sum(
      receipts.filter((item) => isDigital(item.paymentMode)),
      (item) => toNumber(item.amount)
    )
    : getDigitalTotal(collections);

  const totalReceipt = receipts.length
    ? sum(receipts, (item) => toNumber(item.amount))
    : totalCashReceipts + totalDigitalReceipts;

  // EXPENSES

  const linkedExpenses =
    data.sectionData?.expenses?.sourceSnapshot?.expenses || [];
  const expenses = [...(data.expenses || []), ...linkedExpenses];

  const totalExpenses = sum(
    expenses,
    (item) => toNumber(item.amount)
  );

  const totalCashExpenses = sum(
    expenses.filter((item) => isCash(item.paymentMode)),
    (item) => toNumber(item.amount)
  );

  const totalDigitalExpenses = sum(
    expenses.filter((item) => isDigital(item.paymentMode)),
    (item) => toNumber(item.amount)
  );

  // ADVANCE SALARY

  const advanceSalary = data.advanceSalary || [];

  const totalAdvanceSalary = sum(
    advanceSalary,
    (item) => toNumber(item.amount)
  );

  const totalCashAdvanceSalary = sum(
    advanceSalary.filter((item) => isCash(item.paymentMode)),
    (item) => toNumber(item.amount)
  );

  const totalDigitalAdvanceSalary = sum(
    advanceSalary.filter((item) => isDigital(item.paymentMode)),
    (item) => toNumber(item.amount)
  );

  const linkedSales =
    data.sectionData?.sales?.sourceSnapshot?.sales || [];
  const netSales = Math.max(
    0,
    sum(salesRows, (item) => toNumber(item.amount)) +
      sum((data.transactions || []).filter((item) =>
        ["CASH_SALE", "ONLINE_SALE", "CREDIT_SALE"].includes(item.transactionType) &&
        item.approvalStatus !== "REJECTED"
      ), (item) => toNumber(item.amount)) +
      sum(linkedSales, (item) => toNumber(item.amount)) -
      sum(data.salesReturns || [], (item) => toNumber(item.amount))
  );

  // PURCHASE BILLS

  const linkedPurchaseBills =
    data.sectionData?.purchases?.sourceSnapshot?.bills || [];
  const purchaseBills = [...(data.purchaseBills || []), ...linkedPurchaseBills];

  const totalPurchaseAmount = sum(
    purchaseBills,
    (item) => toNumber(item.amount)
  );

  const totalCashPurchasePaid = sum(
    purchaseBills,
    (item) => {
      if (
        String(item.paymentStatus || "CREDIT").toUpperCase() ===
        "CASH_PAID"
      ) {
        return isCash(item.paymentMode)
          ? getPurchasePaidAmount(item)
          : 0;
      }

      if (
        String(item.paymentStatus || "").toUpperCase() ===
        "PARTIAL"
      ) {
        return isCash(item.paymentMode)
          ? getPurchasePaidAmount(item)
          : 0;
      }

      return 0;
    }
  );

  const totalDigitalPurchasePaid = sum(
    purchaseBills,
    (item) => {
      const paymentStatus = String(
        item.paymentStatus || "CREDIT"
      ).toUpperCase();

      if (
        paymentStatus === "CASH_PAID" ||
        paymentStatus === "PARTIAL"
      ) {
        return isDigital(item.paymentMode)
          ? getPurchasePaidAmount(item)
          : 0;
      }

      return 0;
    }
  );

  // CASH TRANSFERS

  const cashTransfersIn = data.cashTransfersIn || [];
  const cashTransfersOut = data.cashTransfersOut || [];

  const totalCashTransfersIn = sum(
    cashTransfersIn,
    (item) => toNumber(item.amount)
  );

  let totalCashTransfersOut = sum(
    cashTransfersOut,
    (item) => toNumber(item.amount)
  );

  // OLD OFFICE TRANSFER SUPPORT
  // Avoid double counting when cashTransfersOut is available.

  if (
    cashTransfersOut.length === 0 &&
    data.officeTransfer &&
    isCash(data.officeTransfer.transferMode)
  ) {
    totalCashTransfersOut = toNumber(
      data.officeTransfer.transferAmount
    );
  }

  // SALES RETURNS

  const salesReturns = data.salesReturns || [];

  const totalSalesReturn = sum(
    salesReturns,
    (item) => toNumber(item.amount)
  );

  const totalCashSalesReturn = sum(
    salesReturns.filter((item) => isCash(item.refundMode)),
    (item) => toNumber(item.amount)
  );

  const totalDigitalSalesReturn = sum(
    salesReturns.filter((item) => isDigital(item.refundMode)),
    (item) => toNumber(item.amount)
  );

  // EXPECTED CASH CLOSING

  const openingCashBalance = toNumber(
    data.openingCashBalance
  );

  const closingBalance =
    openingCashBalance +
    (receipts.length
      ? sum(receipts.filter((item) =>
        isCash(item.paymentMode) &&
        !(tracksManualSalesByMode && item.classification === "TODAYS_SALE")
      ), (item) => toNumber(item.amount))
      : toNumber(collections.cash)) +
    cashSalesForClosing +
    transactionCashFlow +
    totalCashTransfersIn -
    totalCashExpenses -
    totalCashAdvanceSalary -
    totalCashPurchasePaid -
    totalCashTransfersOut -
    totalCashSalesReturn;

  // DIGITAL SETTLEMENT

  const totalDigitalPayments =
    totalDigitalExpenses +
    totalDigitalAdvanceSalary +
    totalDigitalPurchasePaid +
    totalDigitalSalesReturn;

  const netDigitalBalance =
    totalDigitalReceipts - totalDigitalPayments;

  return {
    totalReceipt,
    totalCashReceipts,
    totalDigitalReceipts,

    totalExpenses,
    totalCashExpenses,
    totalDigitalExpenses,

    totalAdvanceSalary,
    totalCashAdvanceSalary,

    totalDigitalAdvanceSalary,

    totalPurchaseAmount,
    totalCashPurchasePaid,

    totalDigitalPurchasePaid,

    totalCashTransfersIn,
    totalCashTransfersOut,

    totalSalesReturn,
    totalCashSalesReturn,

    totalDigitalSalesReturn,

    closingBalance,
    netSales,

    digitalSettlement: {
      totalDigitalReceipts,
      totalDigitalPayments,
      netDigitalBalance,
    },
  };
};

// ==========================================
// GET PREVIOUS SUBMITTED CLOSING BALANCE
// ==========================================

const getPreviousSubmittedClosing = async ({
  reportDate,
  reportTime,
  branch,
  storeName,
  storeId,
}) => {
  const previousReport = await DailyCashReport.findOne({
    ...(storeId
      ? {
        $or: [
          { storeId },
          { storeId: null, branch, storeName },
        ],
      }
      : { branch, storeName }),
    status: "APPROVED",
    $and: [
      {
        $or: [
          { reportDate: { $lt: reportDate } },
          {
            reportDate,
            reportTime: { $lt: reportTime },
          },
        ],
      },
    ],
  }).sort({
    reportDate: -1,
    reportTime: -1,
    createdAt: -1,
  });

  return previousReport;
};

const buildStoreReportOptions = (stores) => {
  const branches = new Map();
  for (const store of stores) {
    const storeName = typeof store.storeName === "string" ? store.storeName.trim() : "";
    if (!storeName) continue;

    const key = storeName.toLowerCase();
    const branch = branches.get(key) || {
      branchName: storeName,
      storeName,
      cashierBranches: [],
    };
    const cashierBranches = new Set(branch.cashierBranches);
    [store.city, storeName].forEach((value) => {
      if (typeof value === "string" && value.trim()) {
        cashierBranches.add(value.trim());
      }
    });
    branch.cashierBranches = Array.from(cashierBranches);
    branches.set(key, branch);
  }

  const branchOptions = Array.from(branches.values()).sort((a, b) =>
    a.branchName.localeCompare(b.branchName)
  );
  return {
    branches: branchOptions,
    storesByBranch: Object.fromEntries(
      branchOptions.map(({ branchName, storeName }) => [branchName, [storeName]])
    ),
  };
};

const getDailyCashReportOptions = async (req, res) => {
  try {
    const [stores, cashiers, employees] =
      await Promise.all([
        Store.find({
          status: "ACTIVE",
          ...(req.allowedStoreIds ? { _id: { $in: req.allowedStoreIds } } : {}),
        })
          .select("storeName storeCode city ownershipType managerAssignment.name managerAssignment.user managerAssignment.employee managerAssignment.designation employeeAssignmentDetails.employee employeeAssignmentDetails.name employeeAssignmentDetails.designation employeeAssignmentDetails.employmentStatus cashierAssignment.primary cashierAssignment.alternate cashierAssignment.primaryUser cashierAssignment.alternateUser cashierAssignment.assignedShift cashierAssignment.dailyReportPermission financialSettings.dailyOpeningCash tallyIntegration.closingStockValue tallyIntegration.valuationDate tallyIntegration.godownLocation")
          .populate("managerAssignment.user", "name userId role department")
          .populate("managerAssignment.employee", "name employeeId")
          .populate("cashierAssignment.primary", "name employeeId status")
          .populate("cashierAssignment.alternate", "name employeeId status")
          .populate("cashierAssignment.primaryUser", "name userId status")
          .populate("cashierAssignment.alternateUser", "name userId status")
          .populate("employeeAssignmentDetails.employee", "name employeeId designation status")
          .sort({ storeName: 1 })
          .lean(),
        User.find({
          role: { $in: authorizedCashierRoles },
          status: "ACTIVE",
        })
          .select("_id name userId branch role")
          .sort({ name: 1 })
          .lean(),
        Employee.find({ status: "ACTIVE" })
          .select("_id employeeId name department designation")
          .sort({ name: 1 })
          .lean(),
      ]);

    const { branches, storesByBranch } = buildStoreReportOptions(stores);
    let visibleCashiers = cashiers;
    let visibleEmployees = employees;
    if (req.allowedStoreIds) {
      const userIds = new Set(
        stores.flatMap((store) => [
          store.managerAssignment?.user?._id || store.managerAssignment?.user,
          store.cashierAssignment?.primaryUser?._id || store.cashierAssignment?.primaryUser,
          store.cashierAssignment?.alternateUser?._id || store.cashierAssignment?.alternateUser,
        ]).filter(Boolean).map(String)
      );
      const employeeIds = new Set(
        stores.flatMap((store) => [
          store.managerAssignment?.employee?._id || store.managerAssignment?.employee,
          store.cashierAssignment?.primary?._id || store.cashierAssignment?.primary,
          store.cashierAssignment?.alternate?._id || store.cashierAssignment?.alternate,
          ...(store.employeeAssignmentDetails || []).map((assignment) =>
            assignment.employee?._id || assignment.employee
          ),
        ]).filter(Boolean).map(String)
      );
      visibleCashiers = cashiers.filter((cashier) => userIds.has(String(cashier._id)));
      visibleEmployees = employees.filter((employee) => employeeIds.has(String(employee._id)));
    }

    let previousClosing = null;
    const { branch, storeName, reportDate, reportTime } = req.query;
    if (branch && storeName && reportDate && reportTime) {
      if (
        req.allowedStoreIds &&
        !stores.some((store) => store.storeName === storeName && store.storeName === branch)
      ) {
        return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
      }
      const previousReport = await getPreviousSubmittedClosing({
        branch,
        storeName,
        storeId: stores.find((store) => store.storeName === storeName)?._id,
        reportDate: new Date(reportDate),
        reportTime,
      });
      if (previousReport) {
        previousClosing = {
          amount: getCarryForwardClosingAmount(previousReport),
          reportId: previousReport._id,
        };
      }
    }

    return res.status(200).json({
      success: true,
      branches,
      storesByBranch,
      stores,
      cashiers: visibleCashiers,
      employees: visibleEmployees,
      previousClosing,
    });
  } catch (error) {
    console.error("Get daily cash report options error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch daily cash report options",
    });
  }
};

const validateReportSelection = async ({
  branch,
  storeName,
  storeId,
  cashierId,
  cashierEmployeeId,
  shift,
}) => {
  const storeQuery = storeId && mongoose.isValidObjectId(storeId)
    ? { _id: storeId }
    : { storeName: branch, status: "ACTIVE" };
  const store = await Store.findOne(storeQuery)
    .select("storeName city managerAssignment employeeAssignmentDetails cashierAssignment")
    .populate("managerAssignment.user", "name userId role department")
    .populate("managerAssignment.employee", "name employeeId")
    .populate("employeeAssignmentDetails.employee", "name employeeId designation status")
    .lean();
  if (!store || storeName !== store.storeName || branch !== store.storeName) {
    return { error: "Select a registered store for this branch." };
  }

  const assignment = store.cashierAssignment || {};
  const shiftKey = String(shift || "").toUpperCase().replace(/\s+/g, "_");
  const matchesShift = assignment.assignedShift === "FULL_DAY" || assignment.assignedShift === shiftKey;
  const primary = { employee: assignment.primary, user: assignment.primaryUser };
  const alternate = { employee: assignment.alternate, user: assignment.alternateUser };
  const hasPerson = (slot) => slot.employee || slot.user;
  const expected = matchesShift
    ? (hasPerson(primary) ? primary : alternate)
    : (hasPerson(alternate) ? alternate : primary);

  if (cashierEmployeeId) {
    if (!mongoose.isValidObjectId(cashierEmployeeId)) {
      return { error: "Select the cashier assigned to this store." };
    }
    const assignedCashiers = [
      store.cashierAssignment?.primary,
      store.cashierAssignment?.alternate,
    ].filter(Boolean).map(String);
    const cashier = await Employee.findOne({
      _id: cashierEmployeeId,
      status: "ACTIVE",
    }).select("_id name employeeId");
    if (
      !cashier ||
      !assignedCashiers.includes(String(cashier._id)) ||
      String(expected.employee) !== String(cashier._id) ||
      store.cashierAssignment?.dailyReportPermission === false
    ) {
      return { error: "The selected employee is not an active daily-report cashier assigned to this store." };
    }
    const assistant = (store.employeeAssignmentDetails || []).find((assignment) =>
      assignment.employmentStatus === "ACTIVE" &&
      /assistant\s*manager/i.test(assignment.designation || assignment.employee?.designation || "")
    );
    return {
      store,
      cashier,
      cashierEmployeeId: cashier._id,
      cashierId: null,
      storeManagerEmployeeId: store.managerAssignment?.employee?._id || store.managerAssignment?.employee || null,
      storeManagerUserId: store.managerAssignment?.user?._id || store.managerAssignment?.user || null,
      storeManagerName: store.managerAssignment?.name || store.managerAssignment?.user?.name || store.managerAssignment?.employee?.name || "",
      assistantManagerEmployeeId: assistant?.employee?._id || assistant?.employee || null,
      assistantManagerName: assistant?.name || assistant?.employee?.name || "",
    };
  }

  if (!mongoose.Types.ObjectId.isValid(cashierId)) {
    return { error: "Select an authorized cashier." };
  }

  const hasAssignedUser = Boolean(primary.user || alternate.user);
  if (hasAssignedUser &&
      (String(expected.user) !== String(cashierId) || assignment.dailyReportPermission === false)) {
    return { error: "The selected user is not an active daily-report cashier assigned to this store." };
  }
  const cashierFilter = hasAssignedUser
    ? { _id: cashierId, status: "ACTIVE" }
    : {
      _id: cashierId,
      role: { $in: authorizedCashierRoles },
      status: "ACTIVE",
      branch: { $in: [store.city, store.storeName].filter(Boolean) },
    };
  const cashier = await User.findOne(cashierFilter).select("_id name");

  if (!cashier) {
    return {
      error: "The selected cashier is not an active authorized employee for this branch.",
    };
  }

  const assistant = (store.employeeAssignmentDetails || []).find((assignment) =>
    assignment.employmentStatus === "ACTIVE" &&
    /assistant\s*manager/i.test(assignment.designation || assignment.employee?.designation || "")
  );
  return {
    store,
    cashier,
    cashierId: cashier._id,
    cashierEmployeeId: null,
    storeManagerEmployeeId: store.managerAssignment?.employee?._id || store.managerAssignment?.employee || null,
    storeManagerUserId: store.managerAssignment?.user?._id || store.managerAssignment?.user || null,
    storeManagerName: store.managerAssignment?.name || store.managerAssignment?.user?.name || store.managerAssignment?.employee?.name || "",
    assistantManagerEmployeeId: assistant?.employee?._id || assistant?.employee || null,
    assistantManagerName: assistant?.name || assistant?.employee?.name || "",
  };
};

const resolveAdvanceEmployees = async (advanceSalary = []) => {
  const rows = advanceSalary || [];
  if (!rows.length) return { advanceSalary: rows };
  const ids = rows.map((item) => item.employeeId);
  if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    return { error: "Select an active employee for each salary advance." };
  }
  const employees = await Employee.find({
    _id: { $in: ids },
    status: "ACTIVE",
  }).select("_id name");
  if (employees.length !== new Set(ids.map(String)).size) {
    return { error: "One or more selected salary-advance employees are inactive or unavailable." };
  }
  const byId = new Map(employees.map((employee) => [String(employee._id), employee]));
  return {
    advanceSalary: rows.map((item) => ({
      ...item,
      employeeId: byId.get(String(item.employeeId))._id,
      employeeName: byId.get(String(item.employeeId)).name,
    })),
  };
};

// ==========================================
// CREATE DAILY CASH REPORT
// ==========================================

const createDailyCashReport = async (req, res) => {
  try {
    const {
      reportDate,
      reportTime,
      shift,
      branch,
      storeName,
      storeId,
      cashierId,
      cashierEmployeeId,
      cashierName,
      openingCashBalance,
      openingBalanceReason,
    } = req.body;

    if (
      !reportDate ||
      !reportTime ||
      !shift ||
      !branch ||
      !storeName ||
      openingCashBalance == null ||
      (!cashierId && !cashierEmployeeId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required report information",
      });
    }
    const parsedReportDate = new Date(reportDate);
    const parsedOpeningCash = Number(openingCashBalance);
    if (
      Number.isNaN(parsedReportDate.getTime()) ||
      !/^\d{2}:\d{2}$/.test(reportTime) ||
      !["Morning", "Evening", "Full Day"].includes(shift) ||
      !Number.isFinite(parsedOpeningCash) ||
      parsedOpeningCash < 0
    ) {
      return res.status(400).json({ success: false, message: "Enter a valid report date, time, shift and non-negative opening cash" });
    }

    const selection = await validateReportSelection({
      branch,
      storeName,
      storeId,
      cashierId,
      cashierEmployeeId,
      shift,
    });
    if (selection.error) {
      return res.status(400).json({
        success: false,
        message: selection.error,
      });
    }
    const employeeSelection = await resolveAdvanceEmployees(req.body.advanceSalary);
    if (employeeSelection.error) {
      return res.status(400).json({
        success: false,
        message: employeeSelection.error,
      });
    }

    let finalOpeningCash = parsedOpeningCash;
    let finalOpeningBalanceSource = "MANUAL";
    let openingBalanceStatus = "NOT_REQUIRED";

    const previousReport = await getPreviousSubmittedClosing({
      reportDate,
      reportTime,
      branch,
      storeName,
      storeId: selection.store._id,
    });

    if (previousReport) {
      const verifiedClosing = getCarryForwardClosingAmount(previousReport);
      if (parsedOpeningCash === verifiedClosing) {
        finalOpeningCash = verifiedClosing;
        finalOpeningBalanceSource = "PREVIOUS_CLOSING";
        openingBalanceStatus = "NOT_REQUIRED";
      } else {
        if (typeof openingBalanceReason !== "string" || !openingBalanceReason.trim()) {
          return res.status(400).json({
            success: false,
            message: "A reason is required when opening cash differs from the previous verified closing",
          });
        }
        openingBalanceStatus = "PENDING";
      }
    }

    const reportData = {
      reportDate,
      reportTime,
      shift,
      branch,
      storeName,
      storeId: selection.store._id,
      cashierEmployeeId: selection.cashierEmployeeId,
      cashierId: selection.cashierId,
      cashierName: selection.cashier.name,
      storeManagerEmployeeId: selection.storeManagerEmployeeId,
      storeManagerUserId: selection.storeManagerUserId,
      storeManagerName: selection.storeManagerName,
      assistantManagerEmployeeId: selection.assistantManagerEmployeeId,
      assistantManagerName: selection.assistantManagerName,
      advanceSalary: employeeSelection.advanceSalary,
      openingCashBalance: finalOpeningCash,
      openingBalanceSource: finalOpeningBalanceSource,
      openingBalanceStatus,
      openingBalanceReason: openingBalanceReason?.trim() || "",
      operationsVersion: 2,
    };

    const calculatedTotals = calculateReportTotals(reportData);

    const report = await DailyCashReport.create({
      ...reportData,
      ...calculatedTotals,
      status: "DRAFT",
    });

    return res.status(201).json({
      success: true,
      message: "Daily cash report created successfully",
      report,
    });
  } catch (error) {
    console.error("Create daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create daily cash report",
      error: error.message,
    });
  }
};

// ==========================================
// GET ALL DAILY CASH REPORTS
// ==========================================

const getDailyCashReports = async (req, res) => {
  try {
    const {
      search,
      status,
      branch,
      storeName,
      reportDate,
      startDate,
      endDate,
      managerName,
    } = req.query;

    const filter = req.allowedStoreIds ? { storeId: { $in: req.allowedStoreIds } } : {};

    if (status) {
      filter.status = status;
    }

    if (branch) {
      filter.branch = branch;
    }

    if (storeName) {
      filter.storeName = storeName;
    }

    if (reportDate) {
      filter.reportDate = reportDate;
    }
    if (startDate || endDate) {
      filter.reportDate = {};
      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) return res.status(400).json({ success: false, message: "Invalid start date filter" });
        start.setHours(0, 0, 0, 0);
        filter.reportDate.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) return res.status(400).json({ success: false, message: "Invalid end date filter" });
        end.setHours(23, 59, 59, 999);
        filter.reportDate.$lte = end;
      }
    }
    if (managerName) filter.storeManagerName = managerName;

    if (search) {
      const searchRegex = {
        $regex: search,
        $options: "i",
      };

      filter.$or = [
        { storeName: searchRegex },
        { cashierName: searchRegex },
        { storeManagerName: searchRegex },
        { branch: searchRegex },
      ];
    }

    const reports = await DailyCashReport.find(filter).sort({
      reportDate: -1,
      reportTime: -1,
      createdAt: -1,
    });

    return res.status(200).json({
      success: true,
      count: reports.length,
      reports,
    });
  } catch (error) {
    console.error("Get daily cash reports error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch daily cash reports",
    });
  }
};

// ==========================================
// GET SINGLE DAILY CASH REPORT
// ==========================================

const getDailyCashReportById = async (req, res) => {
  try {
    const { id } = req.params;

    const report = await DailyCashReport.findById(id)
      .populate("storeId", "storeName storeCode")
      .populate("storeManagerEmployeeId", "name employeeId")
      .populate("assistantManagerEmployeeId", "name employeeId")
      .populate("cashierEmployeeId", "name employeeId")
      .populate("transactions.createdBy", "name userId")
      .populate("transactions.approvedBy", "name userId");

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }

    return res.status(200).json({
      success: true,
      report,
    });
  } catch (error) {
    console.error("Get daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch daily cash report",
    });
  }
};

// ==========================================
// UPDATE DAILY CASH REPORT
// ==========================================

const updateDailyCashReport = async (req, res) => {
  try {
    const { id } = req.params;

    const existingReport = await DailyCashReport.findById(id);

    if (!existingReport) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }
    if (existingReport.status === "APPROVED") {
      return res.status(409).json({
        success: false,
        message: "Approved reports are locked and cannot be changed",
      });
    }

    const updateData = { ...req.body };
    [
      "cashierName",
      "storeManagerEmployeeId",
      "storeManagerUserId",
      "storeManagerName",
      "assistantManagerEmployeeId",
      "assistantManagerName",
    ].forEach((field) => delete updateData[field]);

    const nextBranch = updateData.branch || existingReport.branch;
    const nextStoreName = updateData.storeName || existingReport.storeName;
    const nextCashierId = updateData.cashierId !== undefined ? updateData.cashierId : existingReport.cashierId;
    const nextCashierEmployeeId = updateData.cashierEmployeeId !== undefined ? updateData.cashierEmployeeId : existingReport.cashierEmployeeId;
    if (updateData.branch || updateData.storeName || updateData.storeId || updateData.cashierId || updateData.cashierEmployeeId || updateData.shift) {
      const selection = await validateReportSelection({
        branch: nextBranch,
        storeName: nextStoreName,
        storeId: updateData.storeId || existingReport.storeId,
        cashierId: nextCashierId,
        cashierEmployeeId: nextCashierEmployeeId,
        shift: updateData.shift || existingReport.shift,
      });
      if (selection.error) {
        return res.status(400).json({
          success: false,
          message: selection.error,
        });
      }
      updateData.storeId = selection.store._id;
      updateData.cashierId = selection.cashierId;
      updateData.cashierEmployeeId = selection.cashierEmployeeId;
      updateData.cashierName = selection.cashier.name;
      updateData.storeManagerEmployeeId = selection.storeManagerEmployeeId;
      updateData.storeManagerUserId = selection.storeManagerUserId;
      updateData.storeManagerName = selection.storeManagerName;
      updateData.assistantManagerEmployeeId = selection.assistantManagerEmployeeId;
      updateData.assistantManagerName = selection.assistantManagerName;
    }
    if (updateData.advanceSalary) {
      const employeeSelection = await resolveAdvanceEmployees(updateData.advanceSalary);
      if (employeeSelection.error) {
        return res.status(400).json({
          success: false,
          message: employeeSelection.error,
        });
      }
      updateData.advanceSalary = employeeSelection.advanceSalary;
    }

    // PROTECT APPROVAL FIELDS

    const protectedFields = [
      "status",
      "openingBalanceStatus",
      "openingBalanceSource",
      "openingBalanceReason",
      "openingCashBalance",
      "openingBalanceApprovedBy",
      "openingBalanceApprovedAt",
      "openingBalanceRejectedBy",
      "openingBalanceRejectedAt",
      "openingBalanceRejectionReason",
      "approvedBy",
      "approvedAt",
      "rejectedBy",
      "rejectedAt",
      "rejectionReason",
      "sectionData",
      "sectionProgress",
      "sectionAudit",
      "sourceRecords",
      "submittedBy",
      "submittedAt",
      "verifiedBy",
      "verifiedAt",
    ];

    protectedFields.forEach((field) => {
      delete updateData[field];
    });
    if (["VERIFIED", "REJECTED"].includes(existingReport.status)) {
      updateData.status = "SUBMITTED";
    }

    // OPENING BALANCE RULES

    if (
      existingReport.openingBalanceSource === "PREVIOUS_CLOSING"
    ) {
      updateData.openingCashBalance =
        existingReport.openingCashBalance;

      updateData.openingBalanceSource = "PREVIOUS_CLOSING";
    }

    delete updateData.openingOnlineBalance;

    // MERGE DATA FOR RECALCULATION

    const mergedData = {
      ...existingReport.toObject(),
      ...updateData,
    };

    const calculatedTotals = calculateReportTotals(mergedData);

    const report = await DailyCashReport.findByIdAndUpdate(
      id,
      {
        $set: {
          ...updateData,
          ...calculatedTotals,
        },
        $unset: {
          openingOnlineBalance: 1,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Daily cash report updated successfully",
      report,
    });
  } catch (error) {
    console.error("Update daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update daily cash report",
      error: error.message,
    });
  }
};

// ==========================================
// DELETE DAILY CASH REPORT
// ==========================================

const deleteDailyCashReport = async (req, res) => {
  try {
    const { id } = req.params;

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }
    if (report.status === "APPROVED") {
      return res.status(409).json({
        success: false,
        message: "Approved reports are locked and cannot be deleted",
      });
    }
    await report.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Daily cash report deleted successfully",
    });
  } catch (error) {
    console.error("Delete daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete daily cash report",
    });
  }
};

// ==========================================
// APPROVE OPENING CASH BALANCE
// ==========================================

const approveOpeningBalance = async (req, res) => {
  try {
    const { id } = req.params;

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }
    if (report.status === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved reports are locked" });
    }

    if (report.openingBalanceSource !== "MANUAL") {
      return res.status(400).json({
        success: false,
        message: "Only manual opening cash requires approval",
      });
    }

    if (!report.openingBalanceReason?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Opening cash difference reason is required before approval",
      });
    }

    if (report.openingBalanceStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message: "Opening cash is not pending approval",
      });
    }

    report.openingBalanceStatus = "APPROVED";
    report.openingBalanceApprovedBy = req.user.userId;
    report.openingBalanceApprovedAt = new Date();

    report.openingBalanceRejectedBy = null;
    report.openingBalanceRejectedAt = null;
    report.openingBalanceRejectionReason = "";
    report.sectionAudit.push({
      sectionKey: "opening",
      changedBy: req.user.userId,
      changedAt: new Date(),
      previousData: { openingBalanceStatus: "PENDING" },
      nextData: { openingBalanceStatus: "APPROVED" },
    });

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Opening cash balance approved successfully",
      report,
    });
  } catch (error) {
    console.error("Approve opening balance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to approve opening cash balance",
      error: error.message,
    });
  }
};


// ==========================================
// REJECT OPENING CASH BALANCE
// ==========================================

const rejectOpeningBalance = async (req, res) => {
  try {
    const { id } = req.params;
    const { rejectionReason } = req.body;

    if (!rejectionReason || !rejectionReason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Rejection reason is required",
      });
    }

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }
    if (report.status === "APPROVED") {
      return res.status(409).json({ success: false, message: "Approved reports are locked" });
    }

    if (report.openingBalanceSource !== "MANUAL") {
      return res.status(400).json({
        success: false,
        message: "Only manual opening cash can be rejected",
      });
    }

    if (report.openingBalanceStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message: "Opening cash is not pending approval",
      });
    }

    report.openingBalanceStatus = "REJECTED";
    report.openingBalanceRejectedBy = req.user.userId;
    report.openingBalanceRejectedAt = new Date();
    report.openingBalanceRejectionReason = rejectionReason.trim();

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Opening cash balance rejected successfully",
      report,
    });
  } catch (error) {
    console.error("Reject opening balance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject opening cash balance",
      error: error.message,
    });
  }
};

// ==========================================
// RESUBMIT REJECTED OPENING CASH BALANCE
// ==========================================

const resubmitOpeningBalance = async (req, res) => {
  try {
    const { id } = req.params;
    const { openingCashBalance, openingBalanceReason } = req.body;

    if (
      openingCashBalance === undefined ||
      openingCashBalance === null ||
      openingCashBalance === "" ||
      !Number.isFinite(Number(openingCashBalance)) ||
      Number(openingCashBalance) < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid opening cash balance",
      });
    }
    if (typeof openingBalanceReason !== "string" || !openingBalanceReason.trim()) {
      return res.status(400).json({
        success: false,
        message: "A reason is required when resubmitting opening cash",
      });
    }

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }

    if (report.openingBalanceSource !== "MANUAL") {
      return res.status(400).json({
        success: false,
        message: "Only manual opening cash can be resubmitted",
      });
    }

    if (report.openingBalanceStatus !== "REJECTED") {
      return res.status(400).json({
        success: false,
        message: "Only rejected opening balances can be resubmitted",
      });
    }

    if (report.status === "APPROVED") {
      return res.status(403).json({
        success: false,
        message: "Approved reports cannot be modified",
      });
    }

    report.openingCashBalance = Number(openingCashBalance);
    report.openingBalanceReason = openingBalanceReason.trim();
    report.openingBalanceStatus = "PENDING";

    // Clear previous rejection details
    report.openingBalanceRejectedBy = null;
    report.openingBalanceRejectedAt = null;
    report.openingBalanceRejectionReason = "";

    // Clear previous opening approval details
    report.openingBalanceApprovedBy = null;
    report.openingBalanceApprovedAt = null;

    // Recalculate report totals
    const calculatedTotals = calculateReportTotals(
      report.toObject()
    );

    Object.assign(report, calculatedTotals);

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Opening cash balance resubmitted for approval",
      report,
    });
  } catch (error) {
    console.error("Resubmit opening balance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to resubmit opening cash balance",
      error: error.message,
    });
  }
};


// ==========================================
// APPROVE DAILY CASH REPORT
// ==========================================

const approveDailyCashReport = async (req, res) => {
  try {
    const { id } = req.params;

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }

    if (
      !["APPROVED", "NOT_REQUIRED"].includes(
        report.openingBalanceStatus
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Opening cash balance must be approved first",
      });
    }

    if (report.status !== "VERIFIED") {
      return res.status(400).json({
        success: false,
        message: "Only verified reports can be approved",
      });
    }
    if (
      report.sectionProgress?.length &&
      getRequiredReportSectionKeys(report).some((key) => !report.sectionProgress.some((section) => section.key === key && section.status === "COMPLETE"))
    ) {
      return res.status(400).json({ success: false, message: "All report sections must be complete before approval" });
    }
    if ((report.transactions || []).some((transaction) => transaction.approvalStatus === "PENDING")) {
      return res.status(409).json({
        success: false,
        message: "All daily transactions must be approved or rejected before report approval",
      });
    }

    report.status = "APPROVED";
    report.approvedBy = req.user.userId;
    report.approvedAt = new Date();
    report.sectionAudit.push({
      sectionKey: "approval",
      changedBy: req.user.userId,
      changedAt: new Date(),
      previousData: { status: "VERIFIED" },
      nextData: { status: "APPROVED" },
    });

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Daily cash report approved successfully",
      report,
    });
  } catch (error) {
    console.error("Approve daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to approve daily cash report",
    });
  }
};

// ==========================================
// REJECT DAILY CASH REPORT
// ==========================================

const rejectDailyCashReport = async (req, res) => {
  try {
    const { id } = req.params;
    const { rejectionReason } = req.body;

    if (!rejectionReason || !rejectionReason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Rejection reason is required",
      });
    }

    const report = await DailyCashReport.findById(id);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Daily cash report not found",
      });
    }

    if (!["SUBMITTED", "VERIFIED"].includes(report.status)) {
      return res.status(400).json({
        success: false,
        message: "Only submitted or verified reports can be rejected",
      });
    }

    const previousStatus = report.status;
    report.status = "REJECTED";
    report.rejectedBy = req.user.userId;
    report.rejectedAt = new Date();
    report.rejectionReason = rejectionReason.trim();
    report.sectionAudit.push({
      sectionKey: "approval",
      changedBy: req.user.userId,
      changedAt: new Date(),
      previousData: { status: previousStatus },
      nextData: { status: "REJECTED", rejectionReason: rejectionReason.trim() },
    });

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Daily cash report rejected successfully",
      report,
    });
  } catch (error) {
    console.error("Reject daily cash report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject daily cash report",
    });
  }
};
// ==========================================
// EXPORT CONTROLLERS
// ==========================================

module.exports = {
  createDailyCashReport,
  getDailyCashReportOptions,
  getDailyCashReports,
  getDailyCashReportById,
  updateDailyCashReport,
  deleteDailyCashReport,
  approveDailyCashReport,
  verifyDailyCashReport,
  rejectDailyCashReport,
  listDailyReportTransactions,
  createDailyReportTransaction,
  updateDailyReportTransaction,
  deleteDailyReportTransaction,
  reviewDailyReportTransaction,
  getDailyTransactionCashEffect,
  calculateReportTotals,
  getCarryForwardClosingAmount,
  getPreviousSubmittedClosing,
  buildStoreReportOptions,
  approveOpeningBalance,
  rejectOpeningBalance,
  resubmitOpeningBalance,
  getDailyCashReportSources,
  saveDailyCashReportSection,
  submitDailyCashReport,
};