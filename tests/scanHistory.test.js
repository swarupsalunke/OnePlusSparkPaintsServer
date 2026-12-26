const test = require("node:test");
const assert = require("node:assert/strict");
const PainterBarcodeScan = require("../models/painter/PainterBarcodeScan");
const TokenRedemption = require("../models/superadmin/TokenRedemption");
const { getPainterScanHistory } = require("../controllers/painter/scanHistoryController");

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

test("scan history includes generated token redemptions in newest-first order", async () => {
  const originals = {
    scansFind: PainterBarcodeScan.find,
    redemptionsFind: TokenRedemption.find,
  };
  const painterId = "507f1f77bcf86cd799439011";
  try {
    PainterBarcodeScan.find = (filter) => {
      assert.equal(filter.painter, painterId);
      return { sort: async () => [] };
    };
    TokenRedemption.find = (filter) => {
      assert.equal(filter.painter, painterId);
      return {
        sort: async () => [
          {
            _id: "507f1f77bcf86cd799439013",
            scannedAt: new Date("2026-12-20T10:00:00Z"),
            productName: "Older product",
            tokenId: "OS-TK-OLDER",
            painterPoints: 60,
            painterCashback: 5,
          },
          {
            _id: "507f1f77bcf86cd799439014",
            scannedAt: new Date("2026-12-21T10:00:00Z"),
            productName: "Newer product",
            tokenId: "OS-TK-NEWER",
            painterPoints: 120,
            painterCashback: 10,
          },
        ],
      };
    };

    const res = response();
    await getPainterScanHistory({ user: { userId: painterId } }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.history.map((item) => item.code), [
      "OS-TK-NEWER",
      "OS-TK-OLDER",
    ]);
    assert.equal(res.body.history[0].product, "Newer product");
    assert.equal(res.body.history[0].rewardPoints, 120);
    assert.equal(res.body.history[0].cashReward, 10);
    assert.equal(res.body.history[0].status, "Success");
  } finally {
    PainterBarcodeScan.find = originals.scansFind;
    TokenRedemption.find = originals.redemptionsFind;
  }
});
