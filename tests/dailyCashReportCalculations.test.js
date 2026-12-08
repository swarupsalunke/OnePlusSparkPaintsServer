const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateReportTotals } = require("../controllers/superadmin/dailyCashReportController");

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
