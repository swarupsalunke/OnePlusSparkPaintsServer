const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const PainterProfile = require("../models/painter/PainterProfile");
const User = require("../models/superadmin/User");
const TokenRedemption = require("../models/superadmin/TokenRedemption");
const controller = require("../controllers/dealer/dealerSparkClubController");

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

test("Dealer points summary uses only mapped Painters and their Dealer token redemptions", async () => {
  const originalProfileFind = PainterProfile.find;
  const originalUserFind = User.find;
  const originalTokenAggregate = TokenRedemption.aggregate;
  const dealerId = new mongoose.Types.ObjectId();
  const painterId = new mongoose.Types.ObjectId();
  let redemptionPipeline;

  PainterProfile.find = (filter) => ({
    select() {
      assert.equal(filter["registrationSource.type"], "DEALER");
      assert.equal(filter["registrationSource.referenceId"], String(dealerId));
      return this;
    },
    lean: async () => [{ painterId }],
  });
  User.find = (filter) => ({
    select() {
      assert.deepEqual(filter._id.$in, [painterId]);
      assert.equal(filter.role, "PAINTER");
      return this;
    },
    sort() {
      return this;
    },
    lean: async () => [{ _id: painterId, name: "Painter One", mobile: "9876543210" }],
  });
  TokenRedemption.aggregate = async (pipeline) => {
    redemptionPipeline = pipeline;
    return [{
      _id: painterId,
      totalTokensScanned: 2,
      totalDealerPointsGenerated: 40,
      totalDealerPointsThisMonth: 20,
      lastTokenScanAt: new Date("2026-12-20T00:00:00.000Z"),
    }];
  };

  try {
    const res = response();
    await controller.getDealerPainterGeneratedPoints({
      user: { userId: dealerId },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.summary, {
      totalPainters: 1,
      totalTokensScanned: 2,
      totalDealerPointsGenerated: 40,
      totalDealerPointsThisMonth: 20,
    });
    assert.equal(res.body.painters[0].totalDealerPointsGenerated, 40);
    assert.equal(redemptionPipeline[0].$match.dealer.toString(), String(dealerId));
    assert.deepEqual(redemptionPipeline[0].$match.painter.$in, [painterId]);
    assert.equal(redemptionPipeline[0].$match.status, "COMPLETED");
  } finally {
    PainterProfile.find = originalProfileFind;
    User.find = originalUserFind;
    TokenRedemption.aggregate = originalTokenAggregate;
  }
});

test("Dealer cannot view generated-point history for a Painter outside their mapping", async () => {
  const originalProfileFindOne = PainterProfile.findOne;
  const originalTokenFind = TokenRedemption.find;
  let redemptionsQueried = false;

  PainterProfile.findOne = () => ({
    select() {
      return this;
    },
    lean: async () => null,
  });
  TokenRedemption.find = () => {
    redemptionsQueried = true;
    return { select() { return this; }, sort() { return this; }, lean: async () => [] };
  };

  try {
    const res = response();
    await controller.getDealerPainterGeneratedPointsDetails({
      user: { userId: new mongoose.Types.ObjectId() },
      params: { painterId: new mongoose.Types.ObjectId().toString() },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.equal(redemptionsQueried, false);
  } finally {
    PainterProfile.findOne = originalProfileFindOne;
    TokenRedemption.find = originalTokenFind;
  }
});

test("Painter details contain dealer-share product, scan, and date histories only", async () => {
  const originalProfileFindOne = PainterProfile.findOne;
  const originalUserFindOne = User.findOne;
  const originalTokenFind = TokenRedemption.find;
  const dealerId = new mongoose.Types.ObjectId();
  const painterId = new mongoose.Types.ObjectId();
  const scannedAt = new Date("2026-12-24T10:00:00.000Z");
  let redemptionFilter;

  PainterProfile.findOne = (filter) => ({
    select() {
      assert.equal(filter.painterId, painterId.toString());
      assert.equal(filter["registrationSource.type"], "DEALER");
      assert.equal(filter["registrationSource.referenceId"], String(dealerId));
      return this;
    },
    lean: async () => ({ name: "Painter One", mobile: "9876543210" }),
  });
  User.findOne = () => ({
    select() {
      return this;
    },
    lean: async () => ({
      _id: painterId,
      name: "Painter One",
      mobile: "9876543210",
      status: "ACTIVE",
    }),
  });
  TokenRedemption.find = (filter) => {
    redemptionFilter = filter;
    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      lean: async () => [{
        tokenId: "TOKEN-1",
        productName: "Classic Interior Emulsion",
        bucketSize: "20 Ltr",
        dealerPoints: 20,
        scannedAt,
      }],
    };
  };

  try {
    const res = response();
    await controller.getDealerPainterGeneratedPointsDetails({
      user: { userId: dealerId },
      params: { painterId: String(painterId) },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.summary, {
      totalTokensScanned: 1,
      totalDealerPointsEarned: 20,
    });
    assert.equal(res.body.productBreakdown[0].dealerPointsGenerated, 20);
    assert.equal(res.body.scanHistory[0].tokenId, "TOKEN-1");
    assert.equal(res.body.dateWisePoints[0].dealerPointsEarned, 20);
    assert.equal(String(redemptionFilter.dealer), String(dealerId));
    assert.equal(String(redemptionFilter.painter), String(painterId));
    assert.equal(redemptionFilter.status, "COMPLETED");
  } finally {
    PainterProfile.findOne = originalProfileFindOne;
    User.findOne = originalUserFindOne;
    TokenRedemption.find = originalTokenFind;
  }
});
