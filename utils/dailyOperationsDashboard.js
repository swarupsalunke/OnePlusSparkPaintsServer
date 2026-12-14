const asNumber = (value) => {
  if (value === "" || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const rows = (value) => Array.isArray(value)
  ? value.filter((item) => item && typeof item === "object" && !Array.isArray(item))
  : [];

const amountOf = (item, key = "amount") => asNumber(item?.[key]) ?? 0;
const sum = (items, select = amountOf) => items.reduce((total, item) => total + select(item), 0);
const normalized = (value) => String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
const isCash = (value) => normalized(value || "CASH") === "CASH";
const isOnline = (value) => ["UPI", "CARD", "NET_BANKING", "OTHER"].includes(normalized(value));

const getRowsAndAvailability = (section, fallbackRows = []) => {
  const sectionRows = rows(section?.manualRows);
  const legacyRows = rows(fallbackRows);
  const entries = sectionRows.length ? sectionRows : legacyRows;
  return {
    entries,
    available: entries.length > 0 || section?.noActivity === true,
  };
};

const getManualReportMetrics = (report) => {
  const sectionData = report.sectionData || {};
  const salesSection = sectionData.sales || null;
  const manualSalesRows = rows(salesSection?.manualRows);
  const legacyCreditBills = !Array.isArray(salesSection?.manualRows) && !manualSalesRows.length
    ? rows(report.creditBills)
    : [];
  const returnSection = sectionData.returns || null;
  const returnData = getRowsAndAvailability(returnSection, report.salesReturns);
  const returnRows = returnData.entries;
  const returnsTotal = sum(returnRows);
  const cashReturnsTotal = sum(returnRows.filter((item) => isCash(item.refundMode)));
  const onlineReturnsTotal = sum(returnRows.filter((item) => isOnline(item.refundMode)));
  let totalSales = null;
  let cashSales = null;
  let onlineSales = null;
  let creditSales = null;
  if (manualSalesRows.length) {
    const grossSales = sum(manualSalesRows);
    cashSales = Math.max(0, sum(manualSalesRows.filter((item) => isCash(item.paymentMode))) - cashReturnsTotal);
    onlineSales = Math.max(0, sum(manualSalesRows.filter((item) => isOnline(item.paymentMode))) - onlineReturnsTotal);
    creditSales = sum(manualSalesRows.filter((item) =>
      normalized(item.paymentMode) === "CREDIT" ||
      normalized(item.paymentStatus) === "CREDIT" ||
      normalized(item.saleType) === "CREDIT" ||
      item.isCredit === true
    ));
    totalSales = Math.max(0, grossSales - returnsTotal);
  } else if (legacyCreditBills.length) {
    creditSales = Math.max(0, sum(legacyCreditBills) - returnsTotal);
    cashSales = 0;
    onlineSales = 0;
    totalSales = creditSales;
  } else if (salesSection?.noActivity === true) {
    totalSales = 0;
    cashSales = 0;
    onlineSales = 0;
    creditSales = 0;
  }
  const paymentSection = sectionData.payments || null;
  const paymentData = getRowsAndAvailability(paymentSection, report.receipts);
  const receipts = paymentData.entries;
  const cashCollections = paymentData.available
    ? sum(receipts.filter((item) => isCash(item.paymentMode)))
    : null;
  const onlineCollections = paymentData.available
    ? sum(receipts.filter((item) => isOnline(item.paymentMode)))
    : null;
  const totalCollections = paymentData.available ? sum(receipts) : null;
  const creditRecovery = paymentData.available
    ? sum(receipts.filter((item) => normalized(item.classification) === "OLD_RECOVERY"))
    : null;

  const expenseSection = sectionData.expenses || null;
  const expenseData = getRowsAndAvailability(expenseSection, report.expenses);
  const expenses = expenseData.available ? sum(expenseData.entries) : null;

  const purchaseSection = sectionData.purchases || null;
  const purchaseData = getRowsAndAvailability(purchaseSection, report.purchaseBills);
  const purchases = purchaseData.entries;

  const attendanceSection = sectionData.attendance || null;
  const attendanceRows = rows(attendanceSection?.manualRows);
  const advanceRows = rows(
    Array.isArray(attendanceSection?.advanceSalary)
      ? attendanceSection.advanceSalary
      : report.advanceSalary
  );
  const attendanceAvailable = attendanceRows.length > 0 || attendanceSection?.noActivity === true;
  const attendance = attendanceAvailable
    ? {
      present: attendanceRows.filter((item) => normalized(item.status) === "PRESENT").length,
      halfDay: attendanceRows.filter((item) => normalized(item.status) === "HALF_DAY").length,
      leave: attendanceRows.filter((item) => normalized(item.status) === "LEAVE").length,
      employeeCount: attendanceRows.length,
    }
    : null;

  const stockSection = sectionData.stock || null;
  const stockRows = rows(stockSection?.manualRows);
  const stockAvailable = stockRows.length > 0 || stockSection?.noActivity === true;
  const stockSummary = {
    inwardValue: stockAvailable
      ? sum(stockRows.filter((item) => normalized(item.movementType) === "INWARD"), (item) => asNumber(item.value) ?? asNumber(item.amount) ?? 0)
      : null,
    outwardValue: stockAvailable
      ? sum(stockRows.filter((item) => normalized(item.movementType) === "OUTWARD"), (item) => asNumber(item.value) ?? asNumber(item.amount) ?? 0)
      : null,
    inwardQuantity: stockAvailable
      ? sum(stockRows.filter((item) => normalized(item.movementType) === "INWARD"), (item) => amountOf(item, "quantity"))
      : null,
    outwardQuantity: stockAvailable
      ? sum(stockRows.filter((item) => normalized(item.movementType) === "OUTWARD"), (item) => amountOf(item, "quantity"))
      : null,
  };

  const tallySection = sectionData.tally || null;
  const manualStockValue = asNumber(tallySection?.manualValue);
  const closingStockValue = manualStockValue != null ? manualStockValue : null;

  const manualReturns = returnData.entries;
  const cashReturns = sum(manualReturns.filter((item) => isCash(item.refundMode)));
  const cashAdvanceSalary = sum(advanceRows.filter((item) => isCash(item.paymentMode)));
  const cashPurchasePayments = sum(purchases, (item) => {
    const status = normalized(item.paymentStatus || "CREDIT");
    if (status === "CASH_PAID") return isCash(item.paymentMode) ? amountOf(item) : 0;
    if (status === "PARTIAL") return isCash(item.paymentMode) ? amountOf(item, "paidAmount") : 0;
    return 0;
  });
  const expectedCashInputsAvailable = asNumber(report.openingCashBalance) != null &&
    paymentData.available &&
    expenseData.available &&
    (attendanceAvailable || advanceRows.length > 0) &&
    purchaseData.available &&
    returnData.available;
  const cashTransfersOut = rows(report.cashTransfersOut);
  const cashTransferOutAmount = cashTransfersOut.length
    ? sum(cashTransfersOut)
    : isCash(report.officeTransfer?.transferMode)
    ? asNumber(report.officeTransfer?.transferAmount) ?? 0
    : 0;
  const expectedClosingCash = expectedCashInputsAvailable
    ? asNumber(report.openingCashBalance) +
      cashCollections +
      sum(rows(report.cashTransfersIn)) -
      sum(expenseData.entries.filter((item) => isCash(item.paymentMode))) -
      cashAdvanceSalary -
      cashPurchasePayments -
      cashTransferOutAmount -
      cashReturns
    : null;
  const actualClosingCash = asNumber(report.actualClosingCash);
  const cashDifference = actualClosingCash != null && expectedClosingCash != null
    ? actualClosingCash - expectedClosingCash
    : null;

  return {
    totalSales,
    cashSales,
    onlineSales,
    creditSales,
    cashCollections,
    onlineCollections,
    totalCollections,
    creditRecovery,
    expenses,
    expectedClosingCash,
    actualClosingCash,
    cashDifference,
    stockInwardValue: stockSummary.inwardValue,
    stockOutwardValue: stockSummary.outwardValue,
    stockInwardQuantity: stockSummary.inwardQuantity,
    stockOutwardQuantity: stockSummary.outwardQuantity,
    closingStockValue,
    attendance,
  };
};

const sumKnown = (items, key) => {
  const known = items.map((item) => item[key]).filter((value) => Number.isFinite(value));
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
};

module.exports = {
  getManualReportMetrics,
  sumKnown,
};
