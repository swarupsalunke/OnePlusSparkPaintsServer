const test = require("node:test");
const assert = require("node:assert/strict");
const DailyCashReport = require("../models/superadmin/DailyCashReport");
const cloudinary = require("../config/cloudinary");
const { uploadDailyCashReportFile } = require("../controllers/superadmin/dailyCashReportUploadController");
const { updateDailyCashReport } = require("../controllers/superadmin/dailyCashReportController");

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

test("approved reports cannot be changed to attach a photo", async (t) => {
  t.mock.method(DailyCashReport, "findById", async () => ({ status: "APPROVED" }));
  const res = response();
  await updateDailyCashReport({
    params: { id: "report" },
    body: { openingPhoto: { fileUrl: "https://example.test/open.jpg" } },
  }, res);
  assert.equal(res.statusCode, 403);
});
