const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_TOKEN_POINT_CONFIGURATIONS,
  findTokenPointConfiguration,
  normalizeProductKey,
  normalizePackingSize,
  seedTokenPointConfigurations,
} = require("../utils/tokenPointConfigurations");

test("resolves product variants through configured aliases", () => {
  const config = {
    productKey: "shine interior exterior emulsion",
    aliases: ["dry shield pro"],
    bucketSize: "20 LTR",
  };

  assert.equal(normalizeProductKey("Spark Shine Interior/Exterior Emulsion 20L"), "spark shine interior exterior emulsion");
  assert.equal(
    findTokenPointConfiguration("Spark Shine Interior/Exterior Emulsion 20L", "20 LTR", [config]),
    config
  );
  assert.equal(findTokenPointConfiguration("Unknown Paint", "20 LTR", [config]), null);
});

test("matches configurations against arbitrary Product Management packing sizes", () => {
  const config = {
    productKey: "custom exterior coating",
    aliases: [],
    bucketSize: "4 LTR Pail",
  };

  assert.equal(normalizePackingSize("4 Litre Pail"), "4 ltr pail");
  assert.equal(
    findTokenPointConfiguration("Custom Exterior Coating", "4 Litre", [config]),
    null
  );
  assert.equal(
    findTokenPointConfiguration("Custom Exterior Coating", "4 Litre Pail", [config]),
    config
  );
  assert.equal(
    findTokenPointConfiguration("Custom Exterior Coating", "750 ML Bottle", [config]),
    null
  );
});

test("matches numeric product packing sizes to litre-based point configurations", () => {
  const config = {
    productKey: "classic interior exterior emulsion",
    aliases: [],
    bucketSize: "20 LTR",
  };

  assert.equal(normalizePackingSize("20"), "20 ltr");
  assert.equal(
    findTokenPointConfiguration("Classic Interior/Exterior Emulsion", "20", [config]),
    config
  );
});

test("provides the requested 10L and 20L painter/dealer point defaults", () => {
  assert.deepEqual(
    DEFAULT_TOKEN_POINT_CONFIGURATIONS.map(({ points10, points20 }) => [points10, points20]),
    [
      [[30, 10], [60, 20]],
      [[60, 20], [120, 40]],
      [[90, 30], [180, 60]],
      [[120, 40], [240, 80]],
      [[150, 50], [300, 100]],
      [[180, 60], [360, 120]],
    ]
  );
});

test("seeds twelve configurations without replacing admin-edited values", async () => {
  let operations;
  await seedTokenPointConfigurations({
    async bulkWrite(items, options) {
      operations = items;
      assert.deepEqual(options, { ordered: true });
    },
  });
  assert.equal(operations.length, 12);
  assert.ok(operations.every((operation) => operation.updateOne.upsert));
  assert.ok(operations.every((operation) => operation.updateOne.update.$setOnInsert.totalCashback === 0));
});
