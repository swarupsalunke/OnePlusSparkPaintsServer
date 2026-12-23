const test = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../models/superadmin/Product");
const TokenPointConfiguration = require("../models/superadmin/TokenPointConfiguration");
const { saveConfiguration } = require("../controllers/superadmin/tokenManagementController");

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

test("calculates point and cashback totals on the server", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    update: TokenPointConfiguration.findOneAndUpdate,
  };
  try {
    Product.findOne = () => ({ select: async () => ({ _id: "507f1f77bcf86cd799439011" }) });
    TokenPointConfiguration.find = () => ({ lean: async () => [] });
    TokenPointConfiguration.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.productKey, "classic interior exterior emulsion");
      assert.equal(update.$set.totalPoints, 160);
      assert.equal(update.$set.totalCashback, 0.3);
      return { ...update.$set, isActive: true };
    };
    const res = response();
    await saveConfiguration({
      params: {},
      body: {
        productName: "Classic Interior/Exterior Emulsion",
        bucketSize: "20 LTR",
        painterPoints: 120,
        dealerPoints: 40,
        totalPoints: 9999,
        painterCashback: 0.1,
        dealerCashback: 0.2,
        totalCashback: 0,
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.configuration.totalPoints, 160);
    assert.equal(res.body.configuration.totalCashback, 0.3);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    TokenPointConfiguration.findOneAndUpdate = originals.update;
  }
});

test("rejects fractional point values before persistence", async () => {
  const originalUpdate = TokenPointConfiguration.findOneAndUpdate;
  try {
    TokenPointConfiguration.findOneAndUpdate = async () => {
      assert.fail("Invalid configuration must not be persisted");
    };
    const res = response();
    await saveConfiguration({
      params: {},
      body: {
        productName: "Classic Interior/Exterior Emulsion",
        bucketSize: "20 LTR",
        painterPoints: 10.5,
        dealerPoints: 2,
        painterCashback: 0,
        dealerCashback: 0,
      },
    }, res);
    assert.equal(res.statusCode, 400);
  } finally {
    TokenPointConfiguration.findOneAndUpdate = originalUpdate;
  }
});

test("accepts a packing size that comes from Product Management", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    update: TokenPointConfiguration.findOneAndUpdate,
  };
  try {
    Product.findOne = (filter) => {
      assert.equal(filter.packingSize, "4 LTR Pail");
      return { select: async () => ({ _id: "507f1f77bcf86cd799439011" }) };
    };
    TokenPointConfiguration.find = () => ({ lean: async () => [] });
    TokenPointConfiguration.findOneAndUpdate = async (filter, update) => {
      assert.equal(filter.bucketSize, "4 LTR Pail");
      assert.equal(update.$set.bucketSize, "4 LTR Pail");
      return { ...update.$set, isActive: true };
    };
    const res = response();
    await saveConfiguration({
      params: {},
      body: {
        productName: "Custom Exterior Coating",
        bucketSize: "4 LTR Pail",
        painterPoints: 25,
        dealerPoints: 5,
        painterCashback: 1,
        dealerCashback: 0.5,
      },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.configuration.bucketSize, "4 LTR Pail");
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    TokenPointConfiguration.findOneAndUpdate = originals.update;
  }
});

test("requires an active Product Management record before creating configuration", async () => {
  const originalProductFindOne = Product.findOne;
  try {
    Product.findOne = () => ({ select: async () => null });
    const res = response();
    await saveConfiguration({
      params: {},
      body: {
        productName: "Unlisted Product",
        bucketSize: "4 LTR",
        painterPoints: 25,
        dealerPoints: 5,
        painterCashback: 0,
        dealerCashback: 0,
      },
    }, res);

    assert.equal(res.statusCode, 404);
    assert.match(res.body.message, /active Product Management records/);
  } finally {
    Product.findOne = originalProductFindOne;
  }
});

test("prevents duplicate configurations for normalized product and packing-size mappings", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    update: TokenPointConfiguration.findOneAndUpdate,
  };
  try {
    Product.findOne = () => ({ select: async () => ({ _id: "507f1f77bcf86cd799439011" }) });
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        _id: "507f1f77bcf86cd799439012",
        productKey: "custom exterior coating",
        productName: "Custom Exterior Coating",
        aliases: [],
        bucketSize: "4 LTR",
      }],
    });
    TokenPointConfiguration.findOneAndUpdate = async () => {
      assert.fail("A duplicate point configuration must not be persisted");
    };

    const res = response();
    await saveConfiguration({
      params: {},
      body: {
        productName: "Custom Exterior Coating",
        bucketSize: "4 LTR Bucket",
        painterPoints: 25,
        dealerPoints: 5,
        painterCashback: 1,
        dealerCashback: 0,
      },
    }, res);

    assert.equal(res.statusCode, 409);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    TokenPointConfiguration.findOneAndUpdate = originals.update;
  }
});
