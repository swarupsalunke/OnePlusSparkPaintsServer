const test = require("node:test");
const assert = require("node:assert/strict");
const RecoveryAccount = require("../models/superadmin/RecoveryAccount");
const {
  DEFAULT_CREDIT_PERIOD_DAYS,
  buildAgingSummary,
  calculateInvoiceRecovery,
  isFollowUpDue,
} = require("../utils/recoveryManagement");

test("invoice recovery applies the editable credit period and matches only received payments", () => {
  const invoice = {
    invoice: "INV-100",
    transactionId: "FIN-100",
    date: new Date(2026, 5, 1),
    amount: 100,
    creditPeriodDays: 30,
  };
  const payments = [
    { type: "PAYMENT_RECEIVED", status: "RECEIVED", invoice: "inv-100", amount: 25 },
    { type: "PAYMENT_RECEIVED", status: "PENDING", invoice: "INV-100", amount: 10 },
    { type: "PAYMENT_RECEIVED", status: "RECEIVED", invoice: "OTHER", amount: 50 },
    { type: "PAYMENT_RECEIVED", status: "RECEIVED", invoice: "FIN-100", amount: 15 },
  ];

  const recovery = calculateInvoiceRecovery(invoice, payments, new Date(2026, 6, 15, 12));
  assert.equal(recovery.creditPeriodDays, 30);
  assert.equal(recovery.invoiceAmount, 100);
  assert.equal(recovery.receivedAmount, 40);
  assert.equal(recovery.outstandingAmount, 60);
  assert.equal(recovery.dueDate.getDate(), 1);
  assert.equal(recovery.overdueDays, 14);
});

test("invoice recovery uses the 30-day default when no period was saved", () => {
  const recovery = calculateInvoiceRecovery(
    { transactionId: "INV-DEFAULT", date: new Date(2026, 0, 1), amount: 70 },
    [],
    new Date(2026, 0, 15)
  );

  assert.equal(DEFAULT_CREDIT_PERIOD_DAYS, 30);
  assert.equal(recovery.creditPeriodDays, 30);
  assert.equal(recovery.outstandingAmount, 70);
  assert.equal(recovery.overdueDays, 0);
});

test("aging summary places invoice balances into the expected overdue bands", () => {
  const summary = buildAgingSummary([
    { outstandingAmount: 10, overdueDays: 0 },
    { outstandingAmount: 20, overdueDays: 31 },
    { outstandingAmount: 30, overdueDays: 61 },
    { outstandingAmount: 40, overdueDays: 91 },
    { outstandingAmount: 0, overdueDays: 100, recoveryStatus: "PAID" },
  ]);

  assert.equal(summary.totalOutstanding, 100);
  assert.deepEqual(summary.buckets, {
    days0To30: 10,
    days31To60: 20,
    days61To90: 30,
    above90Days: 40,
  });
});

test("follow-up notification is due on its scheduled day and ignores invalid dates", () => {
  const now = new Date(2026, 6, 20, 10);
  assert.equal(isFollowUpDue(new Date(2026, 6, 20, 23), now), true);
  assert.equal(isFollowUpDue(new Date(2026, 6, 21), now), false);
  assert.equal(isFollowUpDue("not-a-date", now), false);
});

test("recovery history stores separate dated follow-up entries with assigned and actual actors", async () => {
  const RecoveryAccountModel = RecoveryAccount;
  const account = new RecoveryAccountModel({
    customerId: "507f1f77bcf86cd799439011",
    storeId: "507f1f77bcf86cd799439012",
    history: [
      {
        mode: "CALL",
        status: "PAYMENT_PROMISED",
        customerResponse: "Payment next week",
        promisedPaymentAmount: 20000,
        followedBy: "507f1f77bcf86cd799439013",
        assignedTo: "507f1f77bcf86cd799439014",
      },
      {
        mode: "WHATSAPP",
        status: "FOLLOW_UP_PENDING",
        customerResponse: "Requested 5 days",
        followedBy: "507f1f77bcf86cd799439015",
        assignedTo: "507f1f77bcf86cd799439016",
      },
    ],
  });

  assert.equal(account.history.length, 2);
  await account.validate();
  assert.notEqual(account.history[0].followedBy.toString(), account.history[1].followedBy.toString());
  assert.equal(account.history[0].customerResponse, "Payment next week");
  assert.equal(account.history[1].customerResponse, "Requested 5 days");
});
