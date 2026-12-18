const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/superadmin/User");
const DealerRegistration = require("../models/salesExecutive/DealerRegistration");
const PainterRegistration = require("../models/salesExecutive/PainterRegistration");
const PainterProfile = require("../models/painter/PainterProfile");
const PainterBankDetails = require("../models/painter/PainterBankDetails");
const dealerRoutes = require("../routes/salesExecutive/dealerRegistrationRoutes");
const painterRoutes = require("../routes/salesExecutive/painterRegistrationRoutes");
const { createDealerRegistration, reviewDealerRegistration } = require("../controllers/salesExecutive/dealerRegistrationController");
const { createPainterRegistration, getPainterRegistrationById, reviewPainterRegistration } = require("../controllers/salesExecutive/painterRegistrationController");

const id = () => new mongoose.Types.ObjectId();
const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
const file = (name) => [{ path: `https://example.test/${name}` }];

test("dealer registration validates required documents and contact details", async () => {
  const originals = { user: User.findById, userFind: User.findOne, find: DealerRegistration.findOne, create: DealerRegistration.create };
  const executive = id();
  let created;
  try {
    User.findById = async () => ({ _id: executive, role: "SALES_EXECUTIVE" });
    User.findOne = async () => null;
    DealerRegistration.findOne = async () => null;
    DealerRegistration.create = async (data) => { created = data; return data; };
    const req = { user: { userId: executive }, body: {
      dealerName: "Dealer", businessName: "Shop", mobile: "9876543210", email: "Dealer@Example.com",
      address: "Street", city: "City", district: "District", state: "State", pinCode: "411001",
      businessCategory: "Retailer", shopType: "Retail",
    }, files: {} };
    const run = async () => { const res = response(); await createDealerRegistration(req, res); return res; };
    let res = await run();
    assert.equal(res.code, 400);
    assert.ok(res.body.missingDocuments.includes("aadhaar"));
    for (const field of ["gstCertificate", "panCard", "aadhaar", "shopPhotograph", "cancelledCheque", "bankPassbook"]) req.files[field] = file(field);
    req.body.mobile = "123";
    assert.equal((await run()).code, 400);
    req.body.mobile = "9876543210";
    req.body.googleMapLocation = "javascript:alert(1)";
    assert.equal((await run()).code, 400);
    req.body.googleMapLocation = "https://maps.example.test";
    req.body.latitude = "0";
    req.body.longitude = "0";
    res = await run();
    assert.equal(res.code, 201);
    assert.equal(created.email, "dealer@example.com");
    assert.deepEqual(created.gpsCoordinates, { latitude: 0, longitude: 0 });
  } finally {
    User.findById = originals.user;
    User.findOne = originals.userFind;
    DealerRegistration.findOne = originals.find;
    DealerRegistration.create = originals.create;
  }
});

test("painter registration checks data, documents and ownership", async () => {
  const originals = { user: User.findById, userFind: User.findOne, find: PainterRegistration.findOne, create: PainterRegistration.create };
  const executive = id();
  let created;
  try {
    User.findById = async () => ({ _id: executive, role: "SALES_EXECUTIVE", name: "Sales Rep" });
    User.findOne = async () => null;
    PainterRegistration.findOne = async () => null;
    PainterRegistration.create = async (data) => { created = data; return data; };
    const req = { user: { userId: executive }, body: {
      name: "Painter", mobile: "9876543210", address: "Street", city: "City", serviceableArea: "Area",
      experience: "1", specialization: "Interior", bankAccountNumber: "123", ifscCode: "ifsc",
    }, files: { aadhaar: file("aadhaar"), profilePhoto: file("photo") } };
    const run = async () => { const res = response(); await createPainterRegistration(req, res); return res; };
    assert.match((await run()).body.message, /Passbook or Cancelled Cheque/);
    req.files.passbook = file("passbook");
    req.body.experience = "1.5";
    assert.equal((await run()).code, 400);
    req.body.experience = "1";
    assert.equal((await run()).code, 201);
    assert.deepEqual(created.registrationSource, {
      type: "SALES_EXECUTIVE",
      referenceId: String(executive),
      name: "Sales Rep",
    });
    PainterRegistration.findOne = (filter) => {
      assert.equal(String(filter.salesExecutive), String(executive));
      return { populate() { return this; }, then(resolve) { resolve(null); } };
    };
    const result = response();
    await getPainterRegistrationById({ user: { userId: executive, role: "SALES_EXECUTIVE" }, params: { id: String(id()) } }, result);
    assert.equal(result.code, 404);
  } finally {
    User.findById = originals.user;
    User.findOne = originals.userFind;
    PainterRegistration.findOne = originals.find;
    PainterRegistration.create = originals.create;
  }
});

test("review stores correction remarks and painter serviceable area", async () => {
  const originals = {
    userById: User.findById, userFind: User.findOne, userCreate: User.create,
    dealerFind: DealerRegistration.findById, painterFind: PainterRegistration.findById,
    profile: PainterProfile.findOneAndUpdate, bank: PainterBankDetails.findOneAndUpdate,
  };
  const admin = id(), painterUserId = id();
  const dealer = { status: "PENDING", async save() {} };
  const painter = {
    status: "PENDING", mobile: "9876543210", name: "Painter", email: "painter@example.test",
    address: "Home address", city: "City", serviceableArea: "Different service area",
    aadhaar: "a", profilePhoto: "p", passbook: "b", bankAccountNumber: "123", ifscCode: "IFSC",
    registrationSource: { type: "SALES_EXECUTIVE", referenceId: String(id()), name: "Sales Rep" },
    async save() {},
  };
  let profileData;
  try {
    User.findById = async (value) => String(value) === String(admin)
      ? { _id: admin, role: "SUPER_ADMIN" }
      : { _id: painterUserId, async save() {} };
    User.findOne = (query) => query.userId ? { sort: async () => null } : Promise.resolve(null);
    User.create = async () => ({ _id: painterUserId, email: painter.email });
    DealerRegistration.findById = async () => dealer;
    PainterRegistration.findById = async () => painter;
    PainterProfile.findOneAndUpdate = async (filter, data) => { if (data.registrationSource) profileData = data; };
    PainterBankDetails.findOneAndUpdate = async () => null;
    let res = response();
    await reviewDealerRegistration({ user: { userId: admin }, params: { id: String(id()) }, body: { status: "CORRECTION_REQUIRED", remarks: "Correct document" } }, res);
    assert.equal(res.code, 200);
    assert.equal(dealer.adminRemarks, "Correct document");
    res = response();
    await reviewPainterRegistration({ user: { userId: admin, role: "SUPER_ADMIN" }, params: { id: String(id()) }, body: { status: "KYC_VERIFIED" } }, res);
    assert.equal(res.code, 200);
    assert.equal(profileData.serviceableArea, "Different service area");
    assert.equal(profileData.registrationSource.type, "SALES_EXECUTIVE");
  } finally {
    User.findById = originals.userById;
    User.findOne = originals.userFind;
    User.create = originals.userCreate;
    DealerRegistration.findById = originals.dealerFind;
    PainterRegistration.findById = originals.painterFind;
    PainterProfile.findOneAndUpdate = originals.profile;
    PainterBankDetails.findOneAndUpdate = originals.bank;
  }
});

test("registration upload endpoints reject unsupported files with JSON errors", async () => {
  const secret = process.env.JWT_SECRET;
  let server;
  try {
    process.env.JWT_SECRET = "registration-test-secret";
    const app = express();
    app.use("/dealer", dealerRoutes);
    app.use("/painter", painterRoutes);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const token = jwt.sign({ userId: String(id()), role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    for (const [route, field] of [["dealer", "aadhaar"], ["painter", "profilePhoto"]]) {
      const body = new FormData();
      body.append(field, new Blob(["bad"], { type: "application/octet-stream" }), "bad.exe");
      const res = await fetch(`http://127.0.0.1:${server.address().port}/${route}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }, body,
      });
      assert.equal(res.status, 400);
      assert.match((await res.json()).message, /File type not allowed|Photo must be/);
    }
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  }
});

test("correction resubmission keeps the same registration and documents, and enforces ownership and status", async () => {
      const originals = {
        userById: User.findById, userFind: User.findOne,
        dealerFind: DealerRegistration.findOne, dealerUpdate: DealerRegistration.findOneAndUpdate,
        painterFind: PainterRegistration.findOne, painterUpdate: PainterRegistration.findOneAndUpdate,
      };
      const executive = id(), registrationId = id(), painterUser = id();
      const dealer = {
        _id: registrationId, status: "CORRECTION_REQUIRED", gstCertificate: "gst", panCard: "pan",
        aadhaar: "aadhaar", shopPhotograph: "photo", cancelledCheque: "cheque", bankPassbook: "passbook",
      };
      const painter = {
        _id: registrationId, status: "CORRECTION_REQUIRED", painterUser,
        aadhaar: "aadhaar", profilePhoto: "photo", passbook: "passbook",
      };
      let updated;
      try {
        User.findById = async () => ({ _id: executive, role: "SALES_EXECUTIVE" });
        User.findOne = async () => null;
        for (const [model, record] of [[DealerRegistration, dealer], [PainterRegistration, painter]]) {
          model.findOne = async (filter) => {
            if (filter.salesExecutive) {
              assert.equal(String(filter.salesExecutive), String(executive));
              return record;
            }
            assert.equal(String(filter._id.$ne), String(registrationId));
            return null;
          };
          model.findOneAndUpdate = async (filter, update) => {
            assert.equal(filter.status, "CORRECTION_REQUIRED");
            updated = update.$set;
            return { ...record, ...updated };
          };
        }
        const user = { userId: executive };
        const params = { id: String(registrationId) };
        const cases = [
          [createDealerRegistration, dealer, {
            dealerName: "Dealer", businessName: "Shop", mobile: "9876543210", email: "dealer@example.test",
            address: "Street", city: "City", district: "District", state: "State", pinCode: "411001",
            businessCategory: "Retailer", shopType: "Retail",
          }],
          [createPainterRegistration, painter, {
            name: "Painter", mobile: "9876543211", email: "painter@example.test", address: "Street", city: "City",
            serviceableArea: "Area", experience: "1", specialization: "Interior", bankAccountNumber: "123", ifscCode: "IFSC",
          }],
        ];
        for (const [handler, record, body] of cases) {
          const req = { user, params, body, files: { aadhaar: file("replacement") } };
          let res = response();
          await handler(req, res);
          assert.equal(res.code, 200);
          assert.equal(updated.status, "PENDING");
          assert.equal(updated.adminRemarks, "");
          assert.equal(updated.aadhaar, "https://example.test/replacement");
          assert.equal(updated.profilePhoto || updated.shopPhotograph, "photo");
          record.status = "PENDING";
          res = response();
          await handler(req, res);
          assert.equal(res.code, 409);
          record.status = "CORRECTION_REQUIRED";
        }
        DealerRegistration.findOne = async () => null;
        const denied = response();
        await createDealerRegistration({ user, params, body: {}, files: {} }, denied);
        assert.equal(denied.code, 404);
      } finally {
        User.findById = originals.userById;
        User.findOne = originals.userFind;
        DealerRegistration.findOne = originals.dealerFind;
        DealerRegistration.findOneAndUpdate = originals.dealerUpdate;
        PainterRegistration.findOne = originals.painterFind;
        PainterRegistration.findOneAndUpdate = originals.painterUpdate;
      }
    });

test("painter corrections update the linked account and profile at KYC verification", async () => {
      const originals = {
        userById: User.findById, userFind: User.findOne, painterFind: PainterRegistration.findById,
        profile: PainterProfile.findOneAndUpdate, bank: PainterBankDetails.findOneAndUpdate,
      };
      const painterUser = { _id: id(), kyc: {}, async save() {} };
      const registration = {
        status: "PENDING", painterUser: painterUser._id, name: "Corrected", mobile: "9876543210",
        email: "corrected@example.test", address: "New street", city: "New city", serviceableArea: "New area",
        aadhaar: "new-aadhaar", profilePhoto: "new-photo", passbook: "new-passbook",
        bankAccountNumber: "456", ifscCode: "NEWIFSC", async save() {},
      };
      let profile, bank;
      try {
        User.findById = async () => painterUser;
        User.findOne = async () => null;
        PainterRegistration.findById = async () => registration;
        PainterProfile.findOneAndUpdate = async (filter, data) => { profile = data; };
        PainterBankDetails.findOneAndUpdate = async (filter, data) => { bank = data; };
        const req = { user: { userId: id(), role: "SUPER_ADMIN" }, params: { id: String(id()) }, body: { status: "KYC_VERIFIED" } };
        const res = response();
        await reviewPainterRegistration(req, res);
        assert.equal(res.code, 200);
        assert.equal(painterUser.name, "Corrected");
        assert.equal(painterUser.kyc.aadhaarImage, "new-aadhaar");
        assert.equal(profile.serviceableArea, "New area");
        assert.equal(bank.accountNumber, "456");
        registration.status = "CORRECTION_REQUIRED";
        const blocked = response();
        await reviewPainterRegistration(req, blocked);
        assert.equal(blocked.code, 409);
      } finally {
        User.findById = originals.userById;
        User.findOne = originals.userFind;
        PainterRegistration.findById = originals.painterFind;
        PainterProfile.findOneAndUpdate = originals.profile;
        PainterBankDetails.findOneAndUpdate = originals.bank;
      }
    });
