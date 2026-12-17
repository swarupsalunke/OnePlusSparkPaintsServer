const test = require("node:test");
const assert = require("node:assert/strict");
const { getManualReportMetrics, sumKnown } = require("../utils/dailyOperationsDashboard");
const { buildComparisonPeriods } = require("../controllers/superadmin/dailyOperationsDashboardController");

test("dashboard metrics use manual report entries and ignore ERP source snapshots", () => {
  const metrics = getManualReportMetrics({
    openingCashBalance: 1000,
    actualClosingCash: 1020,
    closingBalance: 9000,
    netSales: 10000,
    tallyClosingStockAmount: 50000,
    sectionData: {
      sales: {
        manualRows: [
          { amount: 100, paymentMode: "CASH" },
          { amount: 50, paymentMode: "UPI" },
          { amount: 20, paymentMode: "CREDIT" },
        ],
        sourceSnapshot: { sales: [{ amount: 8000 }] },
      },
      returns: { manualRows: [{ amount: 10, refundMode: "CASH" }] },
      payments: {
        manualRows: [
          { amount: 100, paymentMode: "CASH", classification: "OLD_RECOVERY" },
          { amount: 50, paymentMode: "UPI", classification: "TODAYS_SALE" },
        ],
        sourceSnapshot: { receipts: [{ amount: 7000, paymentMode: "CASH" }] },
      },
      expenses: {
        manualRows: [{ amount: 20, paymentMode: "CASH" }],
        sourceSnapshot: { expenses: [{ amount: 6000, paymentMode: "CASH" }] },
      },
      attendance: {
        manualRows: [{ employeeName: "A", status: "PRESENT" }],
        advanceSalary: [{ amount: 10, paymentMode: "CASH" }],
      },
      purchases: {
        manualRows: [{ amount: 30, paidAmount: 30, paymentMode: "CASH", paymentStatus: "CASH_PAID" }],
        sourceSnapshot: { bills: [{ amount: 5000, paymentMode: "CASH", paymentStatus: "CASH_PAID" }] },
      },
      stock: {
        manualRows: [
          { movementType: "INWARD", quantity: 2, value: 80 },
          { movementType: "OUTWARD", quantity: 1, value: 30 },
        ],
        sourceSnapshot: { stockMovements: [{ quantity: 99, amount: 9999 }] },
      },
      tally: { manualValue: "200" },
    },
  });

  assert.equal(metrics.totalSales, 160);
  assert.equal(metrics.cashSales, 90);
  assert.equal(metrics.onlineSales, 50);
  assert.equal(metrics.creditSales, 20);
  assert.equal(metrics.totalCollections, 150);
  assert.equal(metrics.creditRecovery, 100);
  assert.equal(metrics.expenses, 20);
  assert.equal(metrics.expectedClosingCash, 1130);
  assert.equal(metrics.cashDifference, -110);
  assert.equal(metrics.stockInwardValue, 80);
  assert.equal(metrics.stockOutwardValue, 30);
  assert.equal(metrics.closingStockValue, 200);
  assert.equal(metrics.attendance.present, 1);
});

test("manual cash sales and today's-sale receipts are counted once in dashboard cash", () => {
  const metrics = getManualReportMetrics({
    openingCashBalance: 100,
    sectionData: {
      sales: { manualRows: [{ amount: 50, paymentMode: "CASH" }] },
      payments: {
        manualRows: [
          { amount: 50, paymentMode: "CASH", classification: "TODAYS_SALE" },
          { amount: 20, paymentMode: "CASH", classification: "OLD_RECOVERY" },
        ],
      },
      expenses: { manualRows: [], noActivity: true },
      attendance: { manualRows: [], noActivity: true },
      purchases: { manualRows: [], noActivity: true },
      returns: { manualRows: [], noActivity: true },
    },
  });

  assert.equal(metrics.expectedClosingCash, 170);
});

test("transaction sales appear once in dashboard cash and credit sales stay out of collections", () => {
  const metrics = getManualReportMetrics({
    openingCashBalance: 100,
    transactions: [
      { transactionType: "CASH_SALE", paymentMode: "CASH", amount: 50, approvalStatus: "PENDING" },
      { transactionType: "ONLINE_SALE", paymentMode: "UPI", amount: 30, approvalStatus: "APPROVED" },
      { transactionType: "CREDIT_SALE", paymentMode: "CREDIT", amount: 40, approvalStatus: "APPROVED" },
      { transactionType: "CREDIT_RECOVERY", paymentMode: "CASH", amount: 20, approvalStatus: "PENDING" },
      { transactionType: "CASH_EXPENSE", paymentMode: "CASH", amount: 10, approvalStatus: "PENDING" },
    ],
    sectionData: {
      sales: { manualRows: [] },
      payments: { manualRows: [], noActivity: true },
      expenses: { manualRows: [], noActivity: true },
      attendance: { manualRows: [], noActivity: true },
      purchases: { manualRows: [], noActivity: true },
      returns: { manualRows: [], noActivity: true },
    },
  });

  assert.equal(metrics.totalSales, 120);
  assert.equal(metrics.cashSales, 50);
  assert.equal(metrics.onlineSales, 30);
  assert.equal(metrics.creditSales, 40);
  assert.equal(metrics.cashCollections, 70);
  assert.equal(metrics.onlineCollections, 30);
  assert.equal(metrics.totalCollections, 100);
  assert.equal(metrics.expectedClosingCash, 160);
});

test("dashboard leaves missing manual values blank instead of using linked totals", () => {
  const metrics = getManualReportMetrics({
    openingCashBalance: 300,
    closingBalance: 900,
    actualClosingCash: null,
    netSales: 5000,
    sectionData: {
      sales: { manualRows: [], sourceSnapshot: { sales: [{ amount: 5000 }] } },
      payments: { manualRows: [], sourceSnapshot: { receipts: [{ amount: 4000 }] } },
      expenses: { manualRows: [], sourceSnapshot: { expenses: [{ amount: 1000 }] } },
      purchases: { manualRows: [], sourceSnapshot: { bills: [{ amount: 1500 }] } },
      attendance: { manualRows: [], sourceSnapshot: { attendance: [{ status: "PRESENT" }] } },
      returns: { manualRows: [], sourceSnapshot: {} },
      tally: { sourceSnapshot: {} },
      stock: { manualRows: [], sourceSnapshot: { stockMovements: [{ amount: 2000 }] } },
    },
  });

  assert.equal(metrics.totalSales, null);
  assert.equal(metrics.totalCollections, null);
  assert.equal(metrics.chequeCollections, null);
  assert.equal(metrics.expenses, null);
  assert.equal(metrics.expectedClosingCash, null);
  assert.equal(metrics.actualClosingCash, null);
  assert.equal(metrics.closingStockValue, null);
  assert.equal(sumKnown([{ sales: null }, { sales: 0 }, { sales: 15 }], "sales"), 15);
});

test("dashboard separates cheque collections from online collections", () => {
  const metrics = getManualReportMetrics({
    sectionData: {
      payments: {
        manualRows: [
          { amount: 80, paymentMode: "CHEQUE", classification: "OLD_RECOVERY" },
          { amount: 20, paymentMode: "UPI", classification: "OLD_RECOVERY" },
        ],
      },
    },
  });

  assert.equal(metrics.onlineCollections, 20);
  assert.equal(metrics.chequeCollections, 80);
  assert.equal(metrics.totalCollections, 100);
  assert.equal(metrics.creditRecovery, 100);
});

test("dashboard ignores legacy calculated sales and does not double-subtract credit returns", () => {
  const calculatedOnly = getManualReportMetrics({
    netSales: 5000,
    closingBalance: 4000,
    sectionData: {},
  });
  assert.equal(calculatedOnly.totalSales, null);

  const legacyManual = getManualReportMetrics({
    creditBills: [{ amount: 100 }],
    salesReturns: [{ amount: 10, refundMode: "CASH" }],
    sectionData: {},
  });
  assert.equal(legacyManual.totalSales, 90);
  assert.equal(legacyManual.creditSales, 90);
});

test("daily, weekly and monthly comparisons use matching elapsed periods", () => {
  const periods = buildComparisonPeriods(new Date(Date.UTC(2026, 0, 14)));
  assert.equal(periods.daily.current.label, "2026-01-14");
  assert.equal(periods.daily.previous.label, "2026-01-13");
  assert.equal(periods.weekly.current.label, "2026-01-12 - 2026-01-14");
  assert.equal(periods.weekly.previous.label, "2026-01-05 - 2026-01-07");
  assert.match(periods.monthly.current.label, /2026/);
  assert.match(periods.monthly.previous.label, /2025/);
  assert.equal(periods.monthly.previous.end.getUTCDate(), 14);
});
