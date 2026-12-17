const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildStoreReportOptions,
  calculateReportTotals,
  getCarryForwardClosingAmount,
  getPreviousSubmittedClosing,
  getDailyTransactionCashEffect,
} = require("../controllers/superadmin/dailyCashReportController");
const DailyCashReport = require("../models/superadmin/DailyCashReport");

test("daily report branch options come from created store names", () => {
  const options = buildStoreReportOptions([
    { storeName: "Main Store", city: "Pune" },
    { storeName: "Nagpur Store", city: "Nagpur" },
    { storeName: "Main Store", city: "Pune City" },
    { storeName: "", city: "Ignored" },
  ]);

  assert.deepEqual(options.branches.map(({ branchName }) => branchName), [
    "Main Store",
    "Nagpur Store",
  ]);
  assert.deepEqual(options.storesByBranch["Main Store"], ["Main Store"]);
  assert.deepEqual(
    options.branches[0].cashierBranches,
    ["Pune", "Main Store", "Pune City"]
  );
});

test("closing cash excludes digital receipts and matches the cash formula", () => {
  const totals = calculateReportTotals({
    openingCashBalance: 2000,
    receipts: [
      { paymentMode: "CASH", amount: 50000 },
      { paymentMode: "UPI", amount: 2000 },
      { paymentMode: "NET_BANKING", amount: 3500 },
    ],
    expenses: [{ paymentMode: "CASH", amount: 230 }],
    advanceSalary: [{ paymentMode: "CASH", amount: 1000 }],
    cashTransfersOut: [{ amount: 20000 }],
  });

  assert.equal(totals.closingBalance, 30770);
  assert.equal(totals.totalDigitalReceipts, 5500);
});

test("cash-paid purchases reduce closing cash, while credit purchases do not", () => {
  const cashPaidTotals = calculateReportTotals({
    openingCashBalance: 30770,
    purchaseBills: [{ paymentStatus: "CASH_PAID", paymentMode: "CASH", amount: 150000 }],
  });
  const creditTotals = calculateReportTotals({
    openingCashBalance: 30770,
    purchaseBills: [{ paymentStatus: "CREDIT", paymentMode: "CASH", amount: 150000 }],
  });

  assert.equal(cashPaidTotals.closingBalance, -119230);
  assert.equal(creditTotals.closingBalance, 30770);
});

test("cash refunds and partial cash purchase payments affect cash, not digital settlement", () => {
  const totals = calculateReportTotals({
    openingCashBalance: 1000,
    collections: { cash: 0, upi: 2000 },
    purchaseBills: [
      { paymentStatus: "PARTIAL", paymentMode: "CASH", amount: 1000, paidAmount: 300 },
      { paymentStatus: "CREDIT", paymentMode: "CASH", amount: 500 },
    ],
    salesReturns: [{ refundMode: "CASH", amount: 200 }],
    expenses: [{ paymentMode: "UPI", amount: 500 }],
  });

  assert.equal(totals.closingBalance, 500);
  assert.equal(totals.digitalSettlement.netDigitalBalance, 1500);
});

test("cheque collections are recorded as non-cash but not counted as digital settlement", () => {
  const totals = calculateReportTotals({
    openingCashBalance: 100,
    receipts: [
      { paymentMode: "CASH", amount: 100 },
      { paymentMode: "CHEQUE", amount: 500 },
      { paymentMode: "UPI", amount: 50 },
    ],
    expenses: [{ paymentMode: "CHEQUE", amount: 20 }],
  });

  assert.equal(totals.totalReceipt, 650);
  assert.equal(totals.totalCashReceipts, 100);
  assert.equal(totals.totalDigitalReceipts, 50);
  assert.equal(totals.totalDigitalExpenses, 0);
  assert.equal(totals.closingBalance, 200);
  assert.equal(totals.digitalSettlement.netDigitalBalance, 50);
});

test("manual cash sales and their sale receipts are not double-counted in closing cash", () => {
  const totals = calculateReportTotals({
    openingCashBalance: 100,
    receipts: [
      { classification: "TODAYS_SALE", paymentMode: "CASH", amount: 50 },
      { classification: "OLD_RECOVERY", paymentMode: "CASH", amount: 20 },
    ],
    sectionData: {
      sales: { manualRows: [{ invoiceNo: "INV-1", amount: 50, paymentMode: "CASH" }] },
    },
  });

  assert.equal(totals.closingBalance, 170);
});

test("daily transactions apply cash-only inflow and outflow rules", () => {
  const transactions = [
    { transactionType: "CASH_SALE", paymentMode: "CASH", amount: 100 },
    { transactionType: "ONLINE_SALE", paymentMode: "UPI", amount: 300 },
    { transactionType: "CREDIT_SALE", paymentMode: "CREDIT", amount: 400 },
    { transactionType: "CREDIT_RECOVERY", paymentMode: "CASH", amount: 50 },
    { transactionType: "ADVANCE_RECEIVED", paymentMode: "UPI", amount: 25 },
    { transactionType: "CASH_RECEIVED_FROM_COMPANY", paymentMode: "CASH", amount: 20 },
    { transactionType: "BANK_WITHDRAWAL", paymentMode: "CASH", amount: 30 },
    { transactionType: "CASH_EXPENSE", paymentMode: "CASH", amount: 10 },
    { transactionType: "CASH_DEPOSIT", paymentMode: "CASH", amount: 40 },
    { transactionType: "CUSTOMER_REFUND", paymentMode: "CASH", amount: 15 },
    { transactionType: "SUPPLIER_PAYMENT", paymentMode: "CASH", amount: 20 },
    { transactionType: "PAINTER_CASHBACK_PAID", paymentMode: "CASH", amount: 5 },
    { transactionType: "CASH_TRANSFER_TO_COMPANY", paymentMode: "CASH", amount: 10 },
  ];

  assert.equal(transactions.reduce((total, row) => total + getDailyTransactionCashEffect(row), 0), 100);
  assert.equal(getDailyTransactionCashEffect({
    transactionType: "CASH_SALE",
    paymentMode: "CASH",
    amount: 100,
    approvalStatus: "REJECTED",
  }), 0);
  assert.equal(calculateReportTotals({ openingCashBalance: 500, transactions }).closingBalance, 600);
});

test("linked ERP snapshots are included in totals without creating transactions", () => {
  const totals = calculateReportTotals({
    openingCashBalance: 1000,
    receipts: [{ paymentMode: "CASH", amount: 100 }],
    expenses: [{ paymentMode: "CASH", amount: 50 }],
    sectionData: {
      payments: { sourceSnapshot: { receipts: [{ paymentMode: "CASH", amount: 200 }] } },
      expenses: { sourceSnapshot: { expenses: [{ paymentMode: "CASH", amount: 20 }] } },
      purchases: {
        sourceSnapshot: {
          bills: [{ paymentStatus: "CASH_PAID", paidAmount: 300, amount: 300, paymentMode: "CASH" }],
        },
      },
      sales: {
        manualRows: [{ amount: 600 }],
        sourceSnapshot: { sales: [{ amount: 500 }] },
      },
    },
  });

  assert.equal(totals.closingBalance, 930);
  assert.equal(totals.totalReceipt, 300);
  assert.equal(totals.totalExpenses, 70);
  assert.equal(totals.totalPurchaseAmount, 300);
  assert.equal(totals.netSales, 1100);
});

test("next report opening cash carries forward the previous actual count when available", () => {
  assert.equal(getCarryForwardClosingAmount({ actualClosingCash: 875, closingBalance: 900 }), 875);
  assert.equal(getCarryForwardClosingAmount({ closingBalance: 900 }), 900);
});

test("opening cash lookup uses only the prior approved report for the same store", async (t) => {
  let filter;
  t.mock.method(DailyCashReport, "findOne", (query) => {
    filter = query;
    return { sort: async () => null };
  });

  await getPreviousSubmittedClosing({
    reportDate: new Date("2026-12-17"),
    reportTime: "09:00",
    branch: "Store A",
    storeName: "Store A",
    storeId: "store-id",
  });

  assert.equal(filter.status, "APPROVED");
  assert.deepEqual(filter.$or, [
    { storeId: "store-id" },
    { storeId: null, branch: "Store A", storeName: "Store A" },
  ]);
});
