const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const PainterProfile = require("../models/painter/PainterProfile");
const painterController = require("../controllers/painter/painterProfileController");
const dealerController = require("../controllers/dealer/dealerProfileController");
const dealerKycAccess = require("../middleware/dealerKycAccessMiddleware");
const authController = require("../controllers/superadmin/authController");
const userController = require("../controllers/superadmin/userController");

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("Painter KYC submission uses the authenticated Painter and does not change login status", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const painterId = new mongoose.Types.ObjectId();
  const otherPainterId = new mongoose.Types.ObjectId();
  let userFilter;
  let profileFilter;
  let userSaved = false;
  let profileSaved = false;
  const user = {
    role: "PAINTER",
    status: "ACTIVE",
    kycStatus: "NOT_SUBMITTED",
    kyc: { toObject: () => ({}) },
    save: async () => { userSaved = true; },
  };
  let loginFilter;
  const profile = {
    profileImage: "",
    save: async () => { profileSaved = true; },
  };
  User.findOne = async (filter) => {
    userFilter = filter;
    return user;
  };
  PainterProfile.findOne = async (filter) => {
    profileFilter = filter;
    return profile;
  };

  try {
    const res = response();
    await painterController.submitMyKyc({
      user: { userId: painterId },
      body: {
        painterId: String(otherPainterId),
        aadhaarNumber: "123456789012",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
      },
      files: {
        aadhaar: [{ path: "aadhaar-file" }],
        profilePhoto: [{ path: "profile-photo-file" }],
        bankPassbook: [{ path: "passbook-file" }],
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(userFilter, { _id: painterId, role: "PAINTER" });
    assert.deepEqual(profileFilter, { painterId });
    assert.equal(user.kycStatus, "PENDING");
    assert.equal(user.status, "ACTIVE");
    assert.equal(userSaved, true);
    assert.equal(profileSaved, true);
  } finally {
    User.findOne = originalUserFindOne;
    PainterProfile.findOne = originalProfileFindOne;
  }
});

test("Dealer KYC requires all Admin-reviewable documents before submission", async () => {
  const originalUserFindOne = User.findOne;
  const dealerId = new mongoose.Types.ObjectId();
  let saved = false;
  const dealer = {
    role: "DEALER",
    kycStatus: "NOT_SUBMITTED",
    kyc: {},
    save: async () => { saved = true; },
  };
  User.findOne = async () => dealer;
  const files = {
    aadhaar: [{ path: "aadhaar-file" }],
    panCard: [{ path: "pan-file" }],
    gstCertificate: [{ path: "gst-file" }],
    shopPhotograph: [{ path: "shop-file" }],
    cancelledCheque: [{ path: "cheque-file" }],
  };

  try {
    const res = response();
    await dealerController.submitDealerKyc({
      user: { userId: dealerId },
      body: {
        aadhaarNumber: "123456789012",
        panNumber: "ABCDE1234F",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
      },
      files,
    }, res);

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body.missingDocuments, ["Bank Passbook"]);
    assert.equal(saved, false);

    files.bankPassbook = [{ path: "passbook-file" }];
    const submitted = response();
    await dealerController.submitDealerKyc({
      user: { userId: dealerId },
      body: {
        aadhaarNumber: "123456789012",
        panNumber: "ABCDE1234F",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
      },
      files,
    }, submitted);
    assert.equal(submitted.statusCode, 200);
    assert.equal(dealer.kycStatus, "PENDING");
    assert.equal(dealer.kyc.bankPassbook, "passbook-file");
    assert.equal(saved, true);
  } finally {
    User.findOne = originalUserFindOne;
  }
});

test("Unapproved Dealers can access profile KYC only", async () => {
  const originalFindById = User.findById;
  const dealerId = new mongoose.Types.ObjectId();
  let nextCalled = false;
  const setKycStatus = (status, accountStatus = "ACTIVE") => {
    User.findById = () => ({
      select() {
        return {
          lean: async () => ({ role: "DEALER", status: accountStatus, kycStatus: status }),
        };
      },
    });
  };

  try {
    setKycStatus("PENDING");
    const blockedResponse = response();
    await dealerKycAccess(
      { user: { userId: dealerId }, path: "/spark-club/painters" },
      blockedResponse,
      () => { nextCalled = true; }
    );
    assert.equal(blockedResponse.statusCode, 403);
    assert.equal(blockedResponse.body.code, "DEALER_KYC_REQUIRED");
    assert.equal(nextCalled, false);

    await dealerKycAccess(
      { user: { userId: dealerId }, path: "/profile/kyc-status" },
      response(),
      () => { nextCalled = true; }
    );
    assert.equal(nextCalled, true);

    nextCalled = false;
    setKycStatus("NOT_SUBMITTED", "PENDING");
    const pendingAccountResponse = response();
    await dealerKycAccess(
      { user: { userId: dealerId }, path: "/spark-club/painters" },
      pendingAccountResponse,
      () => { nextCalled = true; }
    );
    assert.equal(pendingAccountResponse.statusCode, 403);
    await dealerKycAccess(
      { user: { userId: dealerId }, path: "/profile/kyc" },
      response(),
      () => { nextCalled = true; }
    );
    assert.equal(nextCalled, true);

    nextCalled = false;
    setKycStatus("APPROVED");
    await dealerKycAccess(
      { user: { userId: dealerId }, path: "/spark-club/painters" },
      response(),
      () => { nextCalled = true; }
    );
    assert.equal(nextCalled, true);
  } finally {
    User.findById = originalFindById;
  }
});

test("Dealer with pending KYC can log in, while other pending accounts remain blocked", async () => {
  const originalReadyState = mongoose.connection.readyState;
  const originalFindOne = User.findOne;
  const originalCompare = bcrypt.compare;
  const originalSecret = process.env.JWT_SECRET;
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: "dealer@example.com",
    password: "hashed-password",
    role: "DEALER",
    status: "PENDING",
    dealerApprovalStatus: "PENDING",
    kycStatus: "NOT_SUBMITTED",
    save: async () => {},
  };
  mongoose.connection.readyState = 1;
  process.env.JWT_SECRET = "dealer-kyc-login-test-secret";
  User.findOne = async (filter) => {
    loginFilter = filter;
    return user;
  };
  bcrypt.compare = async () => true;

  try {
    const dealerResponse = response();
    await authController.loginUser({
      body: { email: "9876543210", password: "password" },
    }, dealerResponse);
    assert.equal(dealerResponse.statusCode, 200);
    assert.equal(dealerResponse.body.user.kycStatus, "NOT_SUBMITTED");
    assert.deepEqual(loginFilter, {
      $or: [{ email: "9876543210" }, { mobile: "9876543210" }],
    });

    user.role = "PAINTER";
    const painterResponse = response();
    await authController.loginUser({
      body: { email: user.email, password: "password" },
    }, painterResponse);
    assert.equal(painterResponse.statusCode, 403);
  } finally {
    mongoose.connection.readyState = originalReadyState;
    User.findOne = originalFindOne;
    bcrypt.compare = originalCompare;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("Admin KYC approval activates a pending Dealer account", async () => {
  const originalFindById = User.findById;
  const dealer = {
    _id: new mongoose.Types.ObjectId(),
    role: "DEALER",
    status: "PENDING",
    kycStatus: "PENDING",
    save: async () => {},
    toObject() {
      return {
        _id: this._id,
        role: this.role,
        status: this.status,
        kycStatus: this.kycStatus,
        dealerApprovalStatus: this.dealerApprovalStatus,
      };
    },
  };
  User.findById = async () => dealer;

  try {
    const res = response();
    await userController.approveKyc({
      params: { id: String(dealer._id) },
      body: {},
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(dealer.kycStatus, "APPROVED");
    assert.equal(dealer.status, "ACTIVE");
    assert.equal(dealer.dealerApprovalStatus, "APPROVED");
  } finally {
    User.findById = originalFindById;
  }
});
