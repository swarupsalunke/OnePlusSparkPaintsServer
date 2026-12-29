const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const PainterProfile = require("../models/painter/PainterProfile");
const PainterAddressDetails = require("../models/painter/PainterAddressDetails");
const PainterScan = require("../models/painter/PainterScan");
const PainterBarcodeScan = require("../models/painter/PainterBarcodeScan");
const QRScanHistory = require("../models/superadmin/QRScanHistory");
const RewardWallet = require("../models/superadmin/RewardWallet");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const PainterFeedback = require("../models/painter/PainterFeedback");
const PainterVoiceImage = require("../models/painter/PainterVoiceImage");
const PainterVoiceVideo = require("../models/painter/PainterVoiceVideo");
const PainterCRMFollowUp = require("../models/painter/PainterCRMFollowUp");
const PainterCRMAssignment = require("../models/painter/PainterCRMAssignment");
const LoyaltyTier = require("../models/superadmin/loyaltyTierModel");
const painterController = require("../controllers/painter/painterProfileController");
const painterEditController = require("../controllers/painter/painterEditProfileController");
const painterCRMController = require("../controllers/superadmin/painterCRMController");
const dealerController = require("../controllers/dealer/dealerProfileController");
const dealerKycAccess = require("../middleware/dealerKycAccessMiddleware");
const authController = require("../controllers/superadmin/authController");
const userController = require("../controllers/superadmin/userController");
const DealerProfile = require("../models/dealer/DealerProfile");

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

test("Painter CRM uses the account KYC status when the profile status is stale", async () => {
  const originalMethods = [
    [User, "find"],
    [PainterProfile, "find"],
    [RewardWallet, "find"],
    [PainterScan, "aggregate"],
    [PainterBarcodeScan, "aggregate"],
    [QRScanHistory, "aggregate"],
    [RewardTransaction, "aggregate"],
    [PainterFeedback, "aggregate"],
    [PainterVoiceImage, "aggregate"],
    [PainterVoiceVideo, "aggregate"],
    [PainterCRMFollowUp, "aggregate"],
    [LoyaltyTier, "find"],
  ].map(([model, method]) => [model, method, model[method]]);
  const painterId = new mongoose.Types.ObjectId();
  const painter = {
    _id: painterId,
    userId: "P-1001",
    name: "Painter",
    mobile: "9876543210",
    status: "ACTIVE",
    kycStatus: "APPROVED",
    createdAt: new Date(),
  };
  const query = (value) => ({
    select() { return this; },
    sort() { return this; },
    lean: async () => value,
  });
  User.find = () => query([painter]);
  PainterProfile.find = () => query([{
    painterId,
    kycStatus: "Pending",
    registrationSource: { type: "DEALER", name: "Dealer" },
  }]);
  RewardWallet.find = () => query([]);
  [
    PainterScan,
    PainterBarcodeScan,
    QRScanHistory,
    RewardTransaction,
    PainterFeedback,
    PainterVoiceImage,
    PainterVoiceVideo,
    PainterCRMFollowUp,
  ].forEach((model) => { model.aggregate = async () => []; });
  LoyaltyTier.find = () => query([]);

  try {
    const res = response();
    await painterCRMController.getPainterCRM({
      user: { role: "SUPER_ADMIN", userId: new mongoose.Types.ObjectId() },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.painters[0].kycStatus, "VERIFIED");
  } finally {
    originalMethods.forEach(([model, method, original]) => { model[method] = original; });
  }
});

test("Painter KYC submission uses the authenticated Painter and does not change login status", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const originalAddressFindOneAndUpdate = PainterAddressDetails.findOneAndUpdate;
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
        accountHolder: "Painter Name",
        bankName: "HDFC Bank",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
        gstNumber: "27ABCDE1234F1Z5",
        shopActLicenceNumber: "SHOP-123",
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
    assert.equal(user.kyc.gstNumber, "27ABCDE1234F1Z5");
    assert.equal(user.kyc.shopActLicenceNumber, "SHOP-123");
    assert.equal(user.status, "ACTIVE");
    assert.equal(userSaved, true);
    assert.equal(profileSaved, true);
  } finally {
    User.findOne = originalUserFindOne;
    PainterProfile.findOne = originalProfileFindOne;
    PainterAddressDetails.findOneAndUpdate = originalAddressFindOneAndUpdate;
  }
});

test("Painter KYC submission requires only an Aadhaar document", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const painterId = new mongoose.Types.ObjectId();
  const user = {
    role: "PAINTER",
    kyc: {},
    save: async () => {},
  };
  const profile = { profileImage: "", save: async () => {} };
  User.findOne = async () => user;
  PainterProfile.findOne = async () => profile;

  try {
    const res = response();
    await painterController.submitMyKyc({
      user: { userId: painterId },
      body: {},
      files: { aadhaar: [{ path: "aadhaar-file" }] },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(user.kyc.aadhaarImage, "aadhaar-file");
  } finally {
    User.findOne = originalUserFindOne;
    PainterProfile.findOne = originalProfileFindOne;
  }
});

test("Approved Painter can update KYC and resubmits it for verification", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const painterId = new mongoose.Types.ObjectId();
  const user = {
    role: "PAINTER",
    status: "ACTIVE",
    kycStatus: "APPROVED",
    kyc: {
      aadhaarImage: "existing-aadhaar",
      profilePhoto: "existing-photo",
      bankPassbook: "existing-passbook",
    },
    save: async () => {},
  };
  const profile = { profileImage: "existing-photo", save: async () => {} };
  User.findOne = async () => user;
  PainterProfile.findOne = async () => profile;

  try {
    const res = response();
    await painterController.submitMyKyc({
      user: { userId: painterId },
      body: {
        aadhaarNumber: "123456789012",
        accountHolder: "Updated Painter",
        bankName: "HDFC Bank",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
      },
      files: {},
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.kycStatus, "PENDING");
    assert.equal(user.kycStatus, "PENDING");
    assert.equal(user.kyc.accountHolder, "Updated Painter");
    assert.equal(user.kyc.aadhaarImage, "existing-aadhaar");
    assert.equal(user.kyc.profilePhoto, "existing-photo");
    assert.equal(user.kyc.bankPassbook, "existing-passbook");
  } finally {
    User.findOne = originalUserFindOne;
    PainterProfile.findOne = originalProfileFindOne;
  }
});

test("Painter 360 profile denies a Dealer access to a Painter outside their registration channel", async () => {
  const originalProfileFind = PainterProfile.find;
  const painterId = new mongoose.Types.ObjectId();
  PainterProfile.find = () => ({
    select() { return this; },
    lean: async () => [],
  });

  try {
    const res = response();
    await painterCRMController.getPainter360Profile({
      user: { role: "DEALER", userId: new mongoose.Types.ObjectId() },
      params: { painterId: String(painterId) },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
  } finally {
    PainterProfile.find = originalProfileFind;
  }
});

test("Painter CRM follow-up stores Painter response, comment and selected status", async () => {
  const originalCreate = PainterCRMFollowUp.create;
  const originalUserFindOne = User.findOne;
  const originalUserFindById = User.findById;
  const originalProfileFindOne = PainterProfile.findOne;
  const painterId = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const painter = {
    _id: painterId,
    name: "Painter",
    userId: "P-1001",
    mobile: "9876543210",
    select: async () => painter,
  };
  const actor = { name: "Admin" };
  const profile = {
    registrationSource: {
      type: "STORE",
      referenceId: "store-123",
      name: "Central Store",
    },
  };
  let savedFollowUp;
  User.findOne = () => ({ select: async () => painter });
  User.findById = () => ({ select: async () => actor });
  PainterProfile.findOne = () => ({ lean: async () => profile });
  PainterCRMFollowUp.create = async (data) => {
    savedFollowUp = data;
    return {
      ...data,
      populate: async function () { return this; },
    };
  };

  try {
    const res = response();
    await painterCRMController.createPainterFollowUp({
      user: { role: "SUPER_ADMIN", userId: actorId },
      params: { painterId: String(painterId) },
      body: {
        purpose: "KYC follow-up",
        contactMethod: "PHONE",
        contactStatus: "CONTACTED",
        response: "Painter requested a callback",
        note: "Discussed pending KYC documents",
        nextAction: "Call after documents are ready",
        status: "PENDING",
        nextFollowUpDate: "2026-12-22",
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(savedFollowUp.response, "Painter requested a callback");
    assert.equal(savedFollowUp.note, "Discussed pending KYC documents");
    assert.equal(savedFollowUp.status, "PENDING");
    assert.equal(savedFollowUp.painterUserId, "P-1001");
    assert.equal(savedFollowUp.channelName, "Central Store");
    assert.equal(savedFollowUp.actorName, "Admin");
    assert.ok(savedFollowUp.followUpDate instanceof Date);
  } finally {
    PainterCRMFollowUp.create = originalCreate;
    User.findOne = originalUserFindOne;
    User.findById = originalUserFindById;
    PainterProfile.findOne = originalProfileFindOne;
  }
});

test("Painter CRM rejects incomplete follow-up entries before saving", async () => {
  const originalCreate = PainterCRMFollowUp.create;
  let saved = false;
  PainterCRMFollowUp.create = async () => { saved = true; };

  try {
    const res = response();
    await painterCRMController.createPainterFollowUp({
      user: { role: "SUPER_ADMIN", userId: new mongoose.Types.ObjectId() },
      params: { painterId: new mongoose.Types.ObjectId().toString() },
      body: { note: "Missing mandatory follow-up fields" },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(saved, false);
  } finally {
    PainterCRMFollowUp.create = originalCreate;
  }
});

test("Permanent executive assignment does not rewrite the Painter registration channel", async () => {
  const originalUserFind = User.find;
  const originalUserFindOne = User.findOne;
  const originalAssignmentCreate = PainterCRMAssignment.create;
  const originalSourceUpdate = PainterProfile.findOneAndUpdate;
  const painterId = new mongoose.Types.ObjectId();
  const executiveId = new mongoose.Types.ObjectId();
  let savedAssignment;
  let sourceChanged = false;
  User.findOne = () => ({ select: async () => ({ _id: executiveId }) });
  User.find = () => ({ distinct: async () => [painterId] });
  PainterCRMAssignment.create = async (data) => {
    savedAssignment = data;
    return { ...data, populate: async function () { return this; } };
  };
  PainterProfile.findOneAndUpdate = async () => { sourceChanged = true; };

  try {
    const res = response();
    await painterCRMController.createPainterCRMAssignment({
      user: { role: "SUPER_ADMIN", userId: new mongoose.Types.ObjectId() },
      body: {
        assignmentType: "PERMANENT_PAINTER",
        assignedTo: String(executiveId),
        painterIds: [String(painterId)],
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(savedAssignment.assignmentType, "PERMANENT_PAINTER");
    assert.equal(String(savedAssignment.painterIds[0]), String(painterId));
    assert.equal(sourceChanged, false);
  } finally {
    User.find = originalUserFind;
    User.findOne = originalUserFindOne;
    PainterCRMAssignment.create = originalAssignmentCreate;
    PainterProfile.findOneAndUpdate = originalSourceUpdate;
  }
});

test("Completing an executive Painter task appends its completion to shared follow-up history", async () => {
  const originalAssignmentFindOne = PainterCRMAssignment.findOne;
  const originalFollowUpFindOne = PainterCRMFollowUp.findOne;
  const originalFollowUpCreate = PainterCRMFollowUp.create;
  const originalUserFindById = User.findById;
  const originalProfileFindOne = PainterProfile.findOne;
  const actorId = new mongoose.Types.ObjectId();
  const painterId = new mongoose.Types.ObjectId();
  const assignmentId = new mongoose.Types.ObjectId();
  let savedFollowUp;
  const assignment = {
    _id: assignmentId,
    assignmentType: "SPECIFIC_TASK",
    assignedTo: actorId,
    assignedBy: new mongoose.Types.ObjectId(),
    painterIds: [painterId],
    taskType: "Token scan support",
    instructions: "Help with the scan",
    status: "PENDING",
    statusHistory: [],
    save: async () => {},
    populate: async function () { return this; },
  };
  PainterCRMAssignment.findOne = async () => assignment;
  PainterCRMFollowUp.findOne = () => ({ select: async () => null });
  PainterCRMFollowUp.create = async (data) => { savedFollowUp = data; };
  User.findById = (id) => ({
    select: async () => String(id) === String(painterId)
      ? { _id: painterId, name: "Painter", userId: "P-1001", mobile: "9876543210" }
      : { name: "Sales Executive", role: "SALES_EXECUTIVE" },
  });
  PainterProfile.findOne = () => ({
    lean: async () => ({ registrationSource: { type: "STORE", referenceId: "store-123", name: "Central Store" } }),
  });

  try {
    const res = response();
    await painterCRMController.updatePainterCRMAssignmentStatus({
      user: { role: "SALES_EXECUTIVE", userId: actorId },
      params: { assignmentId: String(assignmentId) },
      body: { status: "COMPLETED", completionNote: "Painter helped successfully" },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(assignment.status, "COMPLETED");
    assert.equal(savedFollowUp.contactMethod, "TASK");
    assert.equal(savedFollowUp.contactStatus, "TASK_COMPLETED");
    assert.equal(savedFollowUp.channelName, "Central Store");
    assert.equal(String(savedFollowUp.assignment), String(assignmentId));
    assert.equal(savedFollowUp.response, "Painter helped successfully");
  } finally {
    PainterCRMAssignment.findOne = originalAssignmentFindOne;
    PainterCRMFollowUp.findOne = originalFollowUpFindOne;
    PainterCRMFollowUp.create = originalFollowUpCreate;
    User.findById = originalUserFindById;
    PainterProfile.findOne = originalProfileFindOne;
  }
});

test("Painter profile save updates account email and mobile with profile details", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const originalAddressFindOneAndUpdate = PainterAddressDetails.findOneAndUpdate;
  const painterId = new mongoose.Types.ObjectId();
  let userSaved = false;
  let profileSaved = false;
  const user = { save: async () => { userSaved = true; } };
  const profile = { save: async () => { profileSaved = true; } };
  User.findOne = (filter) => filter.$or
    ? { select: async () => null }
    : Promise.resolve(user);
  PainterProfile.findOne = async () => profile;
  let savedAddress;
  PainterAddressDetails.findOneAndUpdate = async (filter, update) => {
    savedAddress = { filter, update };
    return {};
  };

  try {
    const res = response();
    await painterEditController.editPainterProfile({
      user: { userId: painterId },
      body: {
        name: "Painter Updated",
        mobile: "9876543210",
        email: "UPDATED@EXAMPLE.COM",
        address: "12 Main Road",
        city: "Pune",
        district: "Pune",
        state: "Maharashtra",
        pinCode: "411001",
        serviceableArea: "West Pune",
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(user.name, "Painter Updated");
    assert.equal(user.mobile, "9876543210");
    assert.equal(user.email, "updated@example.com");
    assert.equal(user.city, "Pune");
    assert.equal(user.address, "12 Main Road");
    assert.equal(user.district, "Pune");
    assert.equal(user.state, "Maharashtra");
    assert.equal(user.pinCode, "411001");
    assert.equal(profile.name, "Painter Updated");
    assert.equal(profile.email, "updated@example.com");
    assert.equal(profile.city, "Pune");
    assert.equal(profile.serviceableArea, "West Pune");
    assert.equal(savedAddress.filter.painterId, painterId);
    assert.equal(savedAddress.update.$set.address, "12 Main Road");
    assert.equal(savedAddress.update.$set.pinCode, "411001");
    assert.equal(userSaved, true);
    assert.equal(profileSaved, true);
  } finally {
    User.findOne = originalUserFindOne;
    PainterProfile.findOne = originalProfileFindOne;
    PainterAddressDetails.findOneAndUpdate = originalAddressFindOneAndUpdate;
  }
});

test("Dealer profile save updates account contact details and preserves one bank-details form", async () => {
  const originalUserFindOne = User.findOne;
  const originalProfileFindOneAndUpdate = DealerProfile.findOneAndUpdate;
  const dealerId = new mongoose.Types.ObjectId();
  let dealerSaved = false;
  let profileUpdate;
  const dealer = { save: async () => { dealerSaved = true; } };
  User.findOne = (filter) => filter.$or
    ? { select: async () => null }
    : Promise.resolve(dealer);
  DealerProfile.findOneAndUpdate = async (filter, update) => {
    profileUpdate = update;
    return { dealer: dealerId };
  };

  try {
    const res = response();
    await dealerController.createOrUpdateDealerProfile({
      user: { userId: dealerId },
      body: {
        dealerName: "Dealer Owner",
        businessName: "Spark Traders",
        mobileNumber: "9876543210",
        email: "DEALER@EXAMPLE.COM",
        businessAddress: "1 Market Road",
        city: "Pune",
        district: "Pune",
        state: "Maharashtra",
        pinCode: "411001",
        bankName: "HDFC Bank",
        accountHolder: "Dealer Owner",
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(dealer.name, "Dealer Owner");
    assert.equal(dealer.email, "dealer@example.com");
    assert.equal(dealer.mobile, "9876543210");
    assert.equal(dealerSaved, true);
    assert.equal(profileUpdate.$set["bankDetails.bankName"], "HDFC Bank");
    assert.equal(profileUpdate.$set.gstNumber, undefined);
    assert.equal(profileUpdate.$set.panNumber, undefined);
  } finally {
    User.findOne = originalUserFindOne;
    DealerProfile.findOneAndUpdate = originalProfileFindOneAndUpdate;
  }
});

test("Dealer KYC submission requires only an Aadhaar document", async () => {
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
  };

  try {
    const res = response();
    await dealerController.submitDealerKyc({
      user: { userId: dealerId },
      body: {},
      files,
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(dealer.kyc.aadhaarImage, "aadhaar-file");
    assert.equal(dealer.kyc.shopPhotograph, "");
    assert.equal(dealer.kyc.bankPassbook, "");
    assert.equal(dealer.kycStatus, "PENDING");
    assert.equal(saved, true);
  } finally {
    User.findOne = originalUserFindOne;
  }
});

test("Approved Dealer can update KYC and resubmits it for approval", async () => {
  const originalUserFindOne = User.findOne;
  const dealerId = new mongoose.Types.ObjectId();
  const dealer = {
    role: "DEALER",
    kycStatus: "APPROVED",
    kyc: {
      aadhaarImage: "existing-aadhaar",
      shopPhotograph: "existing-shop-photo",
      bankPassbook: "existing-passbook",
    },
    save: async () => {},
  };
  User.findOne = async () => dealer;

  try {
    const res = response();
    await dealerController.submitDealerKyc({
      user: { userId: dealerId },
      body: {
        aadhaarNumber: "123456789012",
        bankAccountNumber: "1234567890",
        ifscCode: "HDFC0001234",
      },
      files: {},
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.kycStatus, "PENDING");
    assert.equal(dealer.kycStatus, "PENDING");
    assert.equal(dealer.kyc.aadhaarImage, "existing-aadhaar");
    assert.equal(dealer.kyc.shopPhotograph, "existing-shop-photo");
    assert.equal(dealer.kyc.bankPassbook, "existing-passbook");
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
