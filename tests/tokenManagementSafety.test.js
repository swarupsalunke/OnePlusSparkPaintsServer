const test = require("node:test");
const assert = require("node:assert/strict");
const GeneratedToken = require("../models/superadmin/GeneratedToken");
const TokenRedemption = require("../models/superadmin/TokenRedemption");
const {
  deleteToken,
  updateToken,
} = require("../controllers/superadmin/tokenManagementController");

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("token update uses an atomic status predicate to avoid racing redemption", async () => {
  const originals = {
    findOneAndUpdate: GeneratedToken.findOneAndUpdate,
    findById: GeneratedToken.findById,
  };
  let updateFilter;
  try {
    GeneratedToken.findOneAndUpdate = async (filter) => {
      updateFilter = filter;
      return null;
    };
    GeneratedToken.findById = () => ({
      select: async () => ({ status: "Used" }),
    });

    const res = response();
    await updateToken({
      params: { id: "507f1f77bcf86cd799439031" },
      body: { action: "block" },
    }, res);

    assert.deepEqual(updateFilter, {
      _id: "507f1f77bcf86cd799439031",
      status: { $in: ["Not Used", "Expired"] },
    });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /Used tokens/);
  } finally {
    GeneratedToken.findOneAndUpdate = originals.findOneAndUpdate;
    GeneratedToken.findById = originals.findById;
  }
});

test("deletion cannot remove a token concurrently claimed by redemption", async () => {
  const originals = {
    redemptionExists: TokenRedemption.exists,
    findOneAndDelete: GeneratedToken.findOneAndDelete,
    findById: GeneratedToken.findById,
  };
  let deleteFilter;
  try {
    TokenRedemption.exists = async () => null;
    GeneratedToken.findOneAndDelete = async (filter) => {
      deleteFilter = filter;
      return null;
    };
    GeneratedToken.findById = () => ({
      select: async () => ({ status: "Used" }),
    });

    const res = response();
    await deleteToken({
      params: { id: "507f1f77bcf86cd799439032" },
    }, res);

    assert.deepEqual(deleteFilter, {
      _id: "507f1f77bcf86cd799439032",
      status: { $in: ["Not Used", "Expired", "Blocked"] },
    });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /completed transaction/);
  } finally {
    TokenRedemption.exists = originals.redemptionExists;
    GeneratedToken.findOneAndDelete = originals.findOneAndDelete;
    GeneratedToken.findById = originals.findById;
  }
});

test("rejects impossible expiry dates when updating a token", async () => {
  const originalUpdate = GeneratedToken.findOneAndUpdate;
  try {
    GeneratedToken.findOneAndUpdate = async () => {
      assert.fail("Invalid dates must not update a token");
    };
    const res = response();
    await updateToken({
      params: { id: "507f1f77bcf86cd799439033" },
      body: { expiresAt: "2099-02-31" },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /expiry date/);
  } finally {
    GeneratedToken.findOneAndUpdate = originalUpdate;
  }
});
