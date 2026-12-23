const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getLitreBucket,
  mergeProductPointRules,
  normalizeProductKey,
  resolveProductPoints,
} = require("../utils/productPointRules");

test("normalizes product names across litre-size variants", () => {
  assert.equal(
    normalizeProductKey("Acrylic Interior/Exterior Primer 20L Bucket"),
    "acrylic interior exterior primer"
  );
});

test("resolves the client chart points for 10L and 20L products", () => {
  const rules = mergeProductPointRules();

  assert.equal(
    resolveProductPoints(
      {
        productName: "Acrylic Interior/Exterior Primer",
        packingSize: "10L Bucket",
      },
      rules
    ),
    30
  );
  assert.equal(
    resolveProductPoints(
      {
        productName: "Acrylic Interior/Exterior Primer 20L",
        packingSize: "20L Drum",
      },
      rules
    ),
    60
  );
  assert.equal(
    resolveProductPoints(
      {
        productName: "Spark Shine Interior/Exterior Emulsion 20L",
        packingSize: "20 LTR Bucket",
      },
      rules
    ),
    180
  );
  assert.equal(getLitreBucket("10"), "10L");
  assert.equal(getLitreBucket("20"), "20L");
});

test("keeps all six product point chart defaults in sync with the client image", () => {
  const rules = mergeProductPointRules();

  assert.deepEqual(
    rules.slice(0, 6).map(({ points10L, points20L }) => [points10L, points20L]),
    [
      [30, 60],
      [60, 120],
      [90, 180],
      [120, 240],
      [150, 300],
      [180, 360],
    ]
  );
});

test("uses saved values over the client chart defaults", () => {
  const rules = mergeProductPointRules([
    {
      productKey: "acrylic interior exterior primer",
      points10L: 35,
      points20L: 70,
    },
  ]);

  assert.equal(
    resolveProductPoints(
      {
        productName: "Acrylic Interior/Exterior Primer",
        packingSize: "20L Bucket",
      },
      rules
    ),
    70
  );
});

test("does not calculate points for unsupported pack sizes or products", () => {
  const rules = mergeProductPointRules();

  assert.equal(getLitreBucket("5L Can"), null);
  assert.equal(getLitreBucket("40"), null);
  assert.equal(getLitreBucket("40L Bucket"), null);
  assert.equal(
    resolveProductPoints(
      { productName: "Unknown Paint", packingSize: "20L Bucket" },
      rules
    ),
    null
  );
  assert.equal(
    resolveProductPoints(
      { productName: "Acrylic Interior/Exterior Primer", packingSize: "5L Can" },
      rules
    ),
    null
  );
});
