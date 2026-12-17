const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const DailyCashReport = require("../models/superadmin/DailyCashReport");
const Store = require("../models/superadmin/Store");
const cloudinary = require("../config/cloudinary");
const { uploadDailyCashReportFile } = require("../controllers/superadmin/dailyCashReportUploadController");
const {
  submitDailyCashReport,
  updateDailyCashReport,
  verifyDailyCashReport,
  saveDailyCashReportSection,
  createDailyReportTransaction,
} = require("../controllers/superadmin/dailyCashReportController");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("daily reports retain separate opening and closing photo details", async () => {
  const report = new DailyCashReport({
    reportDate: "2026-12-13",
    reportTime: "09:00",
    shift: "Morning",
    branch: "Branch",
    storeName: "Store",
    cashierName: "Cashier",
    openingPhoto: { fileName: "open.jpg", fileUrl: "https://example.test/open.jpg", publicId: "open" },
    closingPhoto: { fileName: "close.jpg", fileUrl: "https://example.test/close.jpg", publicId: "close" },
  });
  await report.validate();
  assert.equal(report.toObject().openingPhoto.publicId, "open");
  assert.equal(report.toObject().closingPhoto.publicId, "close");
});

test("daily reports accept cheque recovery entries", async () => {
  const report = new DailyCashReport({
    reportDate: "2026-12-13",
    reportTime: "09:00",
    shift: "Morning",
    branch: "Branch",
    storeName: "Store",
    cashierName: "Cashier",
    receipts: [{ classification: "OLD_RECOVERY", paymentMode: "CHEQUE", amount: 250 }],
  });

  await report.validate();
  assert.equal(report.receipts[0].paymentMode, "CHEQUE");
});

test("photo uploads accept images in the correct category and reject PDFs", async (t) => {
  let folder;
  t.mock.method(cloudinary.uploader, "upload_stream", (options, callback) => {
    folder = options.folder;
    return { end: () => callback(null, { secure_url: "https://example.test/photo", public_id: "photo" }) };
  });
  for (const category of ["opening-photo", "closing-photo"]) {
    const res = response();
    await uploadDailyCashReportFile({
      body: { category },
      file: { mimetype: "image/jpeg", originalname: "photo.jpg", buffer: Buffer.from("photo") },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(folder, `daily-cash-reports/${category}`);
    assert.equal(res.body.file.fileUrl, "https://example.test/photo");
  }
  const res = response();
  await uploadDailyCashReportFile({
    body: { category: "opening-photo" },
    file: { mimetype: "application/pdf", originalname: "file.pdf", buffer: Buffer.from("pdf") },
  }, res);
  assert.equal(res.statusCode, 400);
});

test("approved reports are locked against edits", async (t) => {
  const report = new DailyCashReport({
    reportDate: "2026-12-13",
    reportTime: "09:00",
    shift: "Morning",
    branch: "Branch",
    storeName: "Store",
    cashierName: "Cashier",
    status: "APPROVED",
  });
  t.mock.method(DailyCashReport, "findById", async () => report);
  t.mock.method(DailyCashReport, "findByIdAndUpdate", async () => {
    assert.fail("Locked reports must not be updated");
  });
  const res = response();
  await updateDailyCashReport({
    params: { id: "report" },
    body: { openingPhoto: { fileUrl: "https://example.test/open.jpg" } },
  }, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /locked/i);
});

test("complete reports submit directly without opening cash approval", async (t) => {
  const sectionKeys = [
    "opening", "sales", "purchases", "payments", "expenses", "attendance",
    "bankTransactions", "stock", "returns", "commission", "customerActivity",
    "painterActivity", "cash", "tally", "submission",
  ];
  const report = {
    status: "DRAFT",
    openingBalanceStatus: "PENDING",
    sectionProgress: sectionKeys.map((key) => ({ key, status: "COMPLETE" })),
    sectionAudit: [],
    async save() {},
  };
  t.mock.method(DailyCashReport, "findById", async () => report);
  const res = response();
  await submitDailyCashReport({
    params: { id: "report" },
    user: { userId: "manager-id" },
  }, res);
  assert.equal(res.body.success, true);
  assert.equal(report.status, "SUBMITTED");
});

test("verification advances a complete submitted report before final approval", async (t) => {
  const sectionKeys = [
    "opening", "sales", "purchases", "payments", "expenses", "bankTransactions",
    "attendance", "stock", "returns", "commission", "customerActivity",
    "painterActivity", "cash", "tally", "submission",
  ];
  const report = {
    status: "SUBMITTED",
    openingBalanceStatus: "NOT_REQUIRED",
    sectionProgress: sectionKeys.map((key) => ({ key, status: "COMPLETE" })),
    sectionAudit: [],
    async save() {},
  };
  t.mock.method(DailyCashReport, "findById", async () => report);
  const res = response();
  await verifyDailyCashReport({
    params: { id: "report" },
    user: { userId: "owner-id" },
  }, res);

  assert.equal(res.body.success, true);
  assert.equal(report.status, "VERIFIED");
  assert.equal(report.verifiedBy, "owner-id");
});

test("bank deposits and withdrawals update expected closing cash", async (t) => {
  const report = new DailyCashReport({
    reportDate: "2026-12-13",
    reportTime: "09:00",
    shift: "Full Day",
    branch: "Branch",
    storeName: "Store",
    cashierName: "Cashier",
    openingCashBalance: 1000,
  });
  t.mock.method(DailyCashReport, "findById", async () => report);
  t.mock.method(DailyCashReport.prototype, "save", async function () { return this; });
  t.mock.method(Store, "findOne", () => ({
    select() { return this; },
    lean: async () => null,
  }));
  const res = response();
  await saveDailyCashReportSection({
    params: { id: String(new mongoose.Types.ObjectId()), sectionKey: "bankTransactions" },
    body: {
      data: {
        manualRows: [
          { transactionType: "DEPOSIT", amount: "200", referenceNo: "DEP-1" },
          { transactionType: "WITHDRAWAL", amount: "50", referenceNo: "WDL-1" },
        ],
      },
    },
    user: { userId: new mongoose.Types.ObjectId() },
  }, res);

  assert.equal(res.body.success, true);
  assert.equal(report.closingBalance, 850);
  assert.equal(report.cashTransfersOut[0].referenceNo, "DEP-1");
  assert.equal(report.cashTransfersIn[0].referenceNo, "WDL-1");
});

test("transactions are separate, affect cash once, and cannot duplicate an invoice", async (t) => {
  const report = new DailyCashReport({
    reportDate: "2026-12-13",
    reportTime: "09:00",
    shift: "Full Day",
    branch: "Branch",
    storeName: "Store",
    cashierName: "Cashier",
    openingCashBalance: 1000,
    transactions: [],
  });
  t.mock.method(DailyCashReport, "findById", async () => report);
  t.mock.method(DailyCashReport.prototype, "save", async function () { return this; });
  t.mock.method(Store, "findOne", () => ({
    select() { return this; },
    lean: async () => null,
  }));
  const request = {
    params: { id: String(new mongoose.Types.ObjectId()) },
    body: {
      transactionDate: "2026-12-13T10:15:00",
      transactionType: "CASH_SALE",
      invoiceNumber: "INV-100",
      amount: "250",
      paymentMode: "CASH",
      description: "Counter sale",
    },
    user: { userId: new mongoose.Types.ObjectId() },
  };
  let res = response();
  await createDailyReportTransaction(request, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.transaction.transactionId.startsWith("TXN-"), true);
  assert.equal(report.transactions.length, 1);
  assert.equal(report.closingBalance, 1250);

  res = response();
  await createDailyReportTransaction(request, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /already exists/i);
});
