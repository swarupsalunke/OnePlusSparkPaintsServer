const test = require("node:test");
const assert = require("node:assert/strict");
const GeneratedToken = require("../models/superadmin/GeneratedToken");
const Product = require("../models/superadmin/Product");
const TokenPointConfiguration = require("../models/superadmin/TokenPointConfiguration");
const {
  generateTokens,
  getCatalog,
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

test("bulk generation inserts unique IDs with a copied reward snapshot", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    insertMany: GeneratedToken.insertMany,
  };
  let inserted;
  try {
    Product.findOne = () => ({
      select: async () => ({
        _id: "507f1f77bcf86cd799439011",
        productName: "Classic Interior/Exterior Emulsion",
        packingSize: "20 LTR Bucket",
      }),
    });
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        productKey: "classic interior exterior emulsion",
        aliases: [],
        bucketSize: "20 LTR",
        isActive: true,
        painterPoints: 120,
        dealerPoints: 40,
        totalPoints: 160,
        painterCashback: 12,
        dealerCashback: 4,
        totalCashback: 16,
      }],
    });
    GeneratedToken.insertMany = async (documents, options) => {
      assert.deepEqual(options, { ordered: true });
      inserted = documents;
      return documents.map((document, index) => ({ ...document, _id: `token-${index}` }));
    };

    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        bucketSize: "20 LTR",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        count: 3,
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(inserted.length, 3);
    assert.equal(new Set(inserted.map(({ tokenId }) => tokenId)).size, 3);
    assert.ok(inserted.every(({ tokenId }) => /^SPK[A-Z0-9]{9}$/.test(tokenId)));
    assert.ok(inserted.every((token) => token.qrPayload === token.tokenId));
    assert.ok(inserted.every((token) => token.status === "Not Used"));
    assert.ok(inserted.every((token) => token.painterPoints === 120 && token.dealerPoints === 40));
    assert.ok(inserted.every((token) =>
      token.totalPoints === 160 &&
      token.tokenCash === 16 &&
      token.painterCashback === 12 &&
      token.dealerCashback === 4 &&
      token.totalCashback === 16
    ));
    assert.equal(res.body.count, 3);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    GeneratedToken.insertMany = originals.insertMany;
  }
});

test("manual generation preserves the supplied ID and proportionally splits Token Cash to cents", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    insertMany: GeneratedToken.insertMany,
  };
  let inserted;
  try {
    Product.findOne = () => ({
      select: async () => ({
        _id: "507f1f77bcf86cd799439011",
        productName: "Custom Exterior Coating",
        packingSize: "4 LTR Pail",
      }),
    });
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        productKey: "custom exterior coating",
        aliases: [],
        bucketSize: "4 LTR Pail",
        isActive: true,
        painterPoints: 120,
        dealerPoints: 40,
        totalPoints: 160,
        painterCashback: 12,
        dealerCashback: 4,
        totalCashback: 16,
      }],
    });
    GeneratedToken.insertMany = async (documents) => {
      inserted = documents;
      return documents;
    };

    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        packingSize: "4 LTR Pail",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        tokenId: "SPK123ABC456",
        tokenCash: 10.01,
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].tokenId, "SPK123ABC456");
    assert.equal(inserted[0].qrPayload, "SPK123ABC456");
    assert.equal(inserted[0].bucketSize, "4 LTR Pail");
    assert.equal(inserted[0].tokenCash, 10.01);
    assert.equal(inserted[0].painterCashback, 7.51);
    assert.equal(inserted[0].dealerCashback, 2.5);
    assert.equal(inserted[0].totalCashback, 10.01);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    GeneratedToken.insertMany = originals.insertMany;
  }
});

test("generation uses edited point and cashback values as the token reward snapshot", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    insertMany: GeneratedToken.insertMany,
  };
  let inserted;
  try {
    Product.findOne = () => ({
      select: async () => ({
        _id: "507f1f77bcf86cd799439011",
        productName: "Classic Interior/Exterior Emulsion",
        packingSize: "20 LTR Bucket",
      }),
    });
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        productKey: "classic interior exterior emulsion",
        aliases: [],
        bucketSize: "20 LTR",
        isActive: true,
        painterPoints: 120,
        dealerPoints: 40,
        totalPoints: 160,
        painterCashback: 12,
        dealerCashback: 4,
        totalCashback: 16,
      }],
    });
    GeneratedToken.insertMany = async (documents) => {
      inserted = documents;
      return documents;
    };

    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        packingSize: "20 LTR",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        count: 2,
        painterPoints: 75,
        dealerPoints: 25,
        painterCashback: 3.25,
        dealerCashback: 1.75,
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(inserted.length, 2);
    assert.ok(inserted.every((token) =>
      token.painterPoints === 75 &&
      token.dealerPoints === 25 &&
      token.totalPoints === 100 &&
      token.painterCashback === 3.25 &&
      token.dealerCashback === 1.75 &&
      token.totalCashback === 5 &&
      token.tokenCash === 5
    ));
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    GeneratedToken.insertMany = originals.insertMany;
  }
});

test("manual generation rejects Token IDs outside the 12-character SPK format", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    insertMany: GeneratedToken.insertMany,
  };
  try {
    Product.findOne = () => ({
      select: async () => ({
        _id: "507f1f77bcf86cd799439011",
        productName: "Custom Exterior Coating",
        packingSize: "4 LTR Pail",
      }),
    });
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        productKey: "custom exterior coating",
        aliases: [],
        bucketSize: "4 LTR Pail",
        isActive: true,
        painterPoints: 120,
        dealerPoints: 40,
        totalPoints: 160,
        painterCashback: 12,
        dealerCashback: 4,
        totalCashback: 16,
      }],
    });
    GeneratedToken.insertMany = async () => {
      assert.fail("Invalid Token IDs must not be inserted");
    };

    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        packingSize: "4 LTR Pail",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        tokenId: "OS-TK-LEGACY",
        tokenCash: 10,
      },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /12 characters: SPK/);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    GeneratedToken.insertMany = originals.insertMany;
  }
});

test("catalog returns active sale-enabled products even when a packing size lacks configuration", async () => {
  const originals = {
    productFind: Product.find,
    configurationFind: TokenPointConfiguration.find,
  };
  let productFilter;
  try {
    Product.find = (filter) => {
      productFilter = filter;
      return {
        select() {
          return this;
        },
        sort() {
          return this;
        },
        lean: async () => [
          {
            _id: "507f1f77bcf86cd799439011",
            productName: "Custom Exterior Coating",
            packingSize: "4 LTR Pail",
          },
          {
            _id: "507f1f77bcf86cd799439012",
            productName: "Custom Exterior Coating",
            packingSize: "750 ML Bottle",
          },
        ],
      };
    };
    TokenPointConfiguration.find = () => ({
      lean: async () => [{
        _id: "507f1f77bcf86cd799439013",
        productKey: "custom exterior coating",
        aliases: [],
        bucketSize: "4 LTR Pail",
        isActive: true,
        painterPoints: 25,
        dealerPoints: 5,
        totalPoints: 30,
        painterCashback: 1,
        dealerCashback: 0.5,
        totalCashback: 1.5,
      }],
    });

    const res = response();
    await getCatalog({}, res);

    assert.deepEqual(productFilter, { status: "ACTIVE", saleEnabled: true });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.products.length, 1);
    assert.equal(res.body.products[0].buckets["4 LTR Pail"].configuration.painterPoints, 25);
    assert.equal(res.body.products[0].buckets["750 ML Bottle"].configuration, null);
  } finally {
    Product.find = originals.productFind;
    TokenPointConfiguration.find = originals.configurationFind;
  }
});

test("refuses token generation when the selected Product Management packing size is unconfigured", async () => {
  const originals = {
    productFindOne: Product.findOne,
    configurationFind: TokenPointConfiguration.find,
    insertMany: GeneratedToken.insertMany,
  };
  try {
    Product.findOne = (filter) => {
      assert.deepEqual(filter, {
        _id: "507f1f77bcf86cd799439011",
        status: "ACTIVE",
        saleEnabled: true,
      });
      return {
        select: async () => ({
          _id: filter._id,
          productName: "New Product",
          packingSize: "1 L Box",
        }),
      };
    };
    TokenPointConfiguration.find = () => ({ lean: async () => [] });
    GeneratedToken.insertMany = async () => {
      assert.fail("A product without point configuration must not generate a token");
    };

    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        packingSize: "1 L Box",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        count: 1,
      },
    }, res);

    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /No active point configuration/);
  } finally {
    Product.findOne = originals.productFindOne;
    TokenPointConfiguration.find = originals.configurationFind;
    GeneratedToken.insertMany = originals.insertMany;
  }
});

test("rejects bulk quantities beyond the endpoint limit", async () => {
  const originalProductFindOne = Product.findOne;
  try {
    Product.findOne = () => assert.fail("Invalid token quantity must be rejected before product lookup");
    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        bucketSize: "20 LTR",
        expiryDate: new Date(Date.now() + 86_400_000).toISOString(),
        count: 5001,
      },
    }, res);
    assert.equal(res.statusCode, 400);
  } finally {
    Product.findOne = originalProductFindOne;
  }
});

test("rejects impossible calendar dates before looking up products", async () => {
  const originalProductFindOne = Product.findOne;
  try {
    Product.findOne = () => {
      assert.fail("Invalid expiry dates must be rejected before product lookup");
    };
    const res = response();
    await generateTokens({
      body: {
        productId: "507f1f77bcf86cd799439011",
        packingSize: "20 LTR",
        expiryDate: "2099-02-31",
        count: 1,
      },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /expiry date/);
  } finally {
    Product.findOne = originalProductFindOne;
  }
});
