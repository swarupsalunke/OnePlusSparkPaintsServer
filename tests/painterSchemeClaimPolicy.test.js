const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getAvailableScanCodes,
  getSchemeScanWindow,
  isPainterSchemeClaimConfigurationValid,
} = require("../utils/painterSchemeClaimPolicy");

test("claimable scans are unique and exclude codes reserved by other claims", () => {
  const scans = [
    { scanCode: "CODE-1" },
    { scanCode: " CODE-1 " },
    { scanCode: "CODE-2" },
    { scanCode: "" },
    { scanCode: "CODE-3" },
  ];

  assert.deepEqual(
    getAvailableScanCodes(scans, ["CODE-2"]),
    ["CODE-1", "CODE-3"]
  );
});

test("painter claim configuration requires a positive integer target and reward", () => {
  const scheme = {
    scanTarget: 3,
    eligibilityRequirement: "ACTIVE_PAINTER",
    schemeType: "REWARD",
    rewardAmount: 50,
  };

  assert.equal(isPainterSchemeClaimConfigurationValid(scheme), true);
  assert.equal(
    isPainterSchemeClaimConfigurationValid({ ...scheme, scanTarget: 2.5 }),
    false
  );
  assert.equal(
    isPainterSchemeClaimConfigurationValid({ ...scheme, rewardAmount: 0 }),
    false
  );
});

test("discount claims do not require a wallet reward amount", () => {
  assert.equal(
    isPainterSchemeClaimConfigurationValid({
      scanTarget: 1,
      eligibilityRequirement: "KYC_APPROVED",
      schemeType: "DISCOUNT",
    }),
    true
  );
});

test("scan window includes the full UTC start and end dates", () => {
  const window = getSchemeScanWindow({
    startDate: new Date("2026-06-10T00:00:00.000Z"),
    endDate: new Date("2026-06-12T00:00:00.000Z"),
  });

  assert.equal(window.$gte.toISOString(), "2026-06-10T00:00:00.000Z");
  assert.equal(window.$lte.toISOString(), "2026-06-12T23:59:59.999Z");
});
