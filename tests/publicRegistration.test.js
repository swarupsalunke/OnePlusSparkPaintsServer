const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/superadmin/User");
const Store = require("../models/superadmin/Store");
const PainterProfile = require("../models/painter/PainterProfile");
const DealerProfile = require("../models/dealer/DealerProfile");
const authController = require("../controllers/superadmin/authController");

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

const userIdQuery = (result) => ({
  sort() { return this; },
  select() { return this; },
  lean: async () => result,
});

test("Painter registration links the entered Captain ID to its account", async () => {
  const originalUserFindOne = User.findOne;
  const originalUserCreate = User.create;
  const originalPainterCreate = PainterProfile.create;
  const originalHash = bcrypt.hash;
  const captainObjectId = new mongoose.Types.ObjectId();
  const accountId = new mongoose.Types.ObjectId();
  const captainId = "USR204";
  const captain = {
    _id: captainObjectId,
    userId: captainId,
    name: "Central Dealer",
    role: "DEALER",
  };
  let createdUser;
  let createdProfile;

  User.findOne = (filter) => {
    if (filter.$or) return { select: async () => null };
    if (filter.userId instanceof RegExp) return userIdQuery(null);
    return {
      select() { return this; },
      lean: async () => filter.userId === captainId ? captain : null,
    };
  };
  User.create = async (data) => {
    createdUser = data;
    return { ...data, _id: accountId };
  };
  PainterProfile.create = async (data) => { createdProfile = data; };
  bcrypt.hash = async () => "hashed-password";

  try {
    const res = response();
    await authController.registerUser({
      body: {
        role: "PAINTER",
        name: "Painter Name",
        mobile: "9876543210",
        email: "PAINTER@EXAMPLE.COM",
        captainId: ` ${captainId} `,
        password: "painter-pass-123",
        confirmPassword: "painter-pass-123",
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(createdUser.role, "PAINTER");
    assert.equal(createdUser.email, "painter@example.com");
    assert.equal(createdUser.status, "ACTIVE");
    assert.equal(createdProfile.email, "painter@example.com");
    assert.deepEqual(createdProfile.registrationSource, {
      type: "DEALER",
      referenceId: String(captainObjectId),
      captainId,
      name: "Central Dealer",
      assignedAt: createdProfile.registrationSource.assignedAt,
    });
  } finally {
    User.findOne = originalUserFindOne;
    User.create = originalUserCreate;
    PainterProfile.create = originalPainterCreate;
    bcrypt.hash = originalHash;
  }
});

test("Painter registration supports Sales Executive and other Captain roles", async () => {
  const originalUserFindOne = User.findOne;
  const originalUserCreate = User.create;
  const originalPainterCreate = PainterProfile.create;
  const originalHash = bcrypt.hash;
  let captain = null;
  let createdProfile;

  User.findOne = (filter) => {
    if (filter.$or) return { select: async () => null };
    if (filter.userId instanceof RegExp) return userIdQuery(null);
    return {
      select() { return this; },
      lean: async () => captain,
    };
  };
  User.create = async (data) => ({ ...data, _id: new mongoose.Types.ObjectId() });
  PainterProfile.create = async (data) => { createdProfile = data; };
  bcrypt.hash = async () => "hashed-password";

  try {
    for (const [role, sourceType] of [
      ["SALES_EXECUTIVE", "SALES_EXECUTIVE"],
      ["STORE_MANAGER", "CAPTAIN"],
    ]) {
      const captainObjectId = new mongoose.Types.ObjectId();
      captain = {
        _id: captainObjectId,
        userId: `USR-${role}`,
        name: "Captain Name",
        role,
      };
      const res = response();
      await authController.registerUser({
        body: {
          role: "PAINTER",
          name: "Painter Name",
          mobile: "9876543210",
          email: `painter-${role.toLowerCase()}@example.com`,
          captainId: captain.userId,
          password: "painter-pass-123",
          confirmPassword: "painter-pass-123",
        },
      }, res);

      assert.equal(res.statusCode, 201);
      assert.equal(createdProfile.registrationSource.type, sourceType);
      assert.equal(createdProfile.registrationSource.referenceId, String(captainObjectId));
      assert.equal(createdProfile.registrationSource.captainId, captain.userId);
    }
  } finally {
    User.findOne = originalUserFindOne;
    User.create = originalUserCreate;
    PainterProfile.create = originalPainterCreate;
    bcrypt.hash = originalHash;
  }
});

test("Public signup is limited to Painter, Dealer and Franchise Owner", async () => {
  for (const role of ["SUPER_ADMIN", "SALES_EXECUTIVE"]) {
    const res = response();
    await authController.registerUser({
      body: { role, name: "User", mobile: "9876543210", password: "password123" },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Franchise Owner/);
  }
});

test("Franchise Owner signup creates a pending manager account without creating a Franchise", async () => {
  const originalUserFindOne = User.findOne;
  const originalUserCreate = User.create;
  const originalHash = bcrypt.hash;
  const originalDealerCreate = DealerProfile.create;
  let dealerProfileCreated = false;
  let createdUser;

  User.findOne = (filter) => filter.$or
    ? { select: async () => null }
    : userIdQuery(null);
  User.create = async (data) => {
    createdUser = data;
    return { ...data, _id: new mongoose.Types.ObjectId() };
  };
  DealerProfile.create = async () => { dealerProfileCreated = true; };
  bcrypt.hash = async () => "hashed-password";

  try {
    const res = response();
    await authController.registerUser({
      body: {
        role: "FRANCHISE_MANAGER",
        name: "Franchise Owner",
        mobile: "9876543210",
        email: "OWNER@EXAMPLE.COM",
        state: "Maharashtra",
        district: "Pune",
        city: "Pune",
        address: "100 Market Road",
        pinCode: "411001",
        password: "franchise-pass-123",
        confirmPassword: "franchise-pass-123",
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(createdUser.role, "FRANCHISE_MANAGER");
    assert.equal(createdUser.name, "Franchise Owner");
    assert.equal(createdUser.status, "PENDING");
    assert.equal(createdUser.email, "owner@example.com");
    assert.equal(createdUser.address, "100 Market Road");
    assert.equal(dealerProfileCreated, false);
    assert.match(res.body.message, /pending Admin approval/);
  } finally {
    User.findOne = originalUserFindOne;
    User.create = originalUserCreate;
    DealerProfile.create = originalDealerCreate;
    bcrypt.hash = originalHash;
  }
});

test("Dealer registration creates a pending account with its business profile", async () => {
  const originalUserFindOne = User.findOne;
  const originalUserCreate = User.create;
  const originalDealerCreate = DealerProfile.create;
  const originalHash = bcrypt.hash;
  const accountId = new mongoose.Types.ObjectId();
  let createdUser;
  let createdProfile;

  User.findOne = (filter) => filter.$or
    ? { select: async () => null }
    : userIdQuery(null);
  User.create = async (data) => {
    createdUser = data;
    return { ...data, _id: accountId };
  };
  DealerProfile.create = async (data) => { createdProfile = data; };
  bcrypt.hash = async () => "hashed-password";

  try {
    const res = response();
    await authController.registerUser({
      body: {
        role: "DEALER",
        businessName: "Spark Traders",
        ownerName: "Owner Name",
        mobile: "9876543210",
        email: "OWNER@EXAMPLE.COM",
        state: "Maharashtra",
        district: "Pune",
        city: "Pune",
        address: "100 Market Road",
        pinCode: "411001",
        password: "dealer-pass-123",
        confirmPassword: "dealer-pass-123",
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(createdUser.role, "DEALER");
    assert.equal(createdUser.status, "PENDING");
    assert.equal(createdUser.kycStatus, "NOT_SUBMITTED");
    assert.equal(createdUser.email, "owner@example.com");
    assert.equal(createdProfile.businessName, "Spark Traders");
    assert.equal(createdProfile.dealerName, "Owner Name");
    assert.equal(createdProfile.pinCode, "411001");
  } finally {
    User.findOne = originalUserFindOne;
    User.create = originalUserCreate;
    DealerProfile.create = originalDealerCreate;
    bcrypt.hash = originalHash;
  }
});

test("Registration channel choices expose names and IDs but not channel codes", async () => {
  const originalStoreFind = Store.find;
  const storeId = new mongoose.Types.ObjectId();
  Store.find = () => ({
    select() { return this; },
    sort() { return this; },
    lean: async () => [{ _id: storeId, storeName: "North Store", storeCode: "ST-991" }],
  });

  try {
    const res = response();
    await authController.getRegistrationChannels({ query: { type: "STORE" } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.channels, [{ id: String(storeId), name: "North Store" }]);
  } finally {
    Store.find = originalStoreFind;
  }
});

test("Franchise registration choices use active, completed franchise stores", async () => {
  const originalStoreFind = Store.find;
  const storeId = new mongoose.Types.ObjectId();
  let storeFilter;
  Store.find = (filter) => {
    storeFilter = filter;
    return {
      select() { return this; },
      sort() { return this; },
      lean: async () => [{ _id: storeId, storeName: "Spark Franchise" }],
    };
  };

  try {
    const res = response();
    await authController.getRegistrationChannels({ query: { type: "FRANCHISE" } }, res);

    assert.deepEqual(storeFilter, {
      isDraft: { $ne: true },
      status: "ACTIVE",
      ownershipType: "FRANCHISE_OWNED",
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.channels, [{ id: String(storeId), name: "Spark Franchise" }]);
  } finally {
    Store.find = originalStoreFind;
  }
});
