const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getPainterTierRewardsDue,
  getPainterTierState,
} = require("../utils/painterLoyaltyTiers");
const { PAINTER_TIERS, DIRECT_CASH_REWARD_CHART, VOICE_OF_PAINTER_MILESTONES } = require("../utils/sparkClubDefaults");
const { isPainterKycEligible } = require("../utils/painterTierRewardService");

const tiers = [
  { tierName: "Spark Start", level: 1, minPoints: 0, maxPoints: 499 },
  { tierName: "Spark Pro", level: 2, minPoints: 500, maxPoints: 1499 },
  { tierName: "Spark Elite", level: 3, minPoints: 1500, maxPoints: 9999 },
];

test("painter tier state resolves configured names and points thresholds", () => {
  const state = getPainterTierState(tiers, 750);

  assert.equal(state.currentTier.tierName, "Spark Pro");
  assert.equal(state.nextTier.tierName, "Spark Elite");
  assert.equal(state.nextTierTarget, 1500);
  assert.equal(state.pointsNeeded, 750);
  assert.equal(state.achievementPercentage, 25);
});

test("painter progress points to the first tier before any tier is earned", () => {
  const state = getPainterTierState(
    [{ tierName: "Spark Start", level: 1, minPoints: 100 }],
    40
  );

  assert.equal(state.currentTier, null);
  assert.equal(state.nextTier.tierName, "Spark Start");
  assert.equal(state.pointsNeeded, 60);
  assert.equal(state.achievementPercentage, 40);
});

test("painter tier state handles the highest and empty tier lists", () => {
  const highestTierState = getPainterTierState(tiers, 2000);
  const emptyState = getPainterTierState([], 2000);

  assert.equal(highestTierState.currentTier.tierName, "Spark Elite");
  assert.equal(highestTierState.nextTier, null);
  assert.equal(highestTierState.achievementPercentage, 100);
  assert.equal(emptyState.currentTier, null);
  assert.equal(emptyState.nextTier, null);
});

test("Spark Club defaults match the client chart tiers and reward counts", () => {
  assert.equal(PAINTER_TIERS[0].tierName, "Spark Club");
  assert.equal(PAINTER_TIERS[0].minPoints, 1001);
  assert.equal(PAINTER_TIERS[0].cashReward, 800);
  assert.equal(PAINTER_TIERS.at(-1).maxPoints, 200000);
  assert.equal(PAINTER_TIERS.at(-1).cashReward, 50000);
  assert.deepEqual(
    PAINTER_TIERS.map(({ tierName, minPoints, maxPoints, cashReward, giftReward }) => [
      tierName,
      minPoints,
      maxPoints,
      cashReward,
      giftReward,
    ]),
    [
      ["Spark Club", 1001, 2499, 800, "Watch"],
      ["Spark Club", 2500, 4999, 1000, "-"],
      ["Active Painter", 5000, 7500, 1500, "Mini TV Speaker"],
      ["Active Painter", 7501, 9999, 2500, "-"],
      ["Spark Icon", 10000, 14999, 3500, "Putty Mixer Machine"],
      ["Spark Icon", 15000, 19999, 5000, "-"],
      ["Spark Champion", 20000, 29999, 7000, "Sanding Machine"],
      ["Spark Champion", 30000, 44999, 10000, "-"],
      ["One Plus Warrior", 45000, 59999, 15000, "Branded 43-inch Smart LED TV"],
      ["One Plus Warrior", 60000, 74999, 20000, "-"],
      ["One Plus Hero", 75000, 99999, 25000, "Branded Fridge / Washing Machine"],
      ["Spark Legend", 100000, 149999, 30000, "Domestic Trip - 1 Person"],
      ["One Plus Lifetime Legend", 150000, 200000, 50000, "International Trip - 1 person"],
    ]
  );
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Interior Primer").cash20L, 50);
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Acrylic Interior Primer").cash10L, 50);
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Luxury Emulsion").cash20L, 250);
  assert.deepEqual(
    VOICE_OF_PAINTER_MILESTONES.map((item) => item.feedbackCount),
    [5, 25, 50, 100, 250]
  );
});

test("tier cash rewards are due once a painter reaches each configured slab", () => {
  const due = getPainterTierRewardsDue(
    [
      { level: 1, minPoints: 1001, cashReward: 800 },
      { level: 2, minPoints: 2500, cashReward: 1000 },
      { level: 3, minPoints: 5000, cashReward: 0 },
    ],
    2500
  );

  assert.deepEqual(due.map((tier) => tier.level), [1, 2]);
});

test("tier cash rewards require approved full painter KYC", () => {
  const approvedPainter = {
    role: "PAINTER",
    status: "ACTIVE",
    kycStatus: "APPROVED",
    kyc: {
      aadhaarNumber: "123456789012",
      aadhaarImage: "aadhaar.jpg",
      panNumber: "ABCDE1234F",
      panImage: "pan.jpg",
      bankAccountNumber: "12345678",
      ifscCode: "ABCD0123456",
      accountHolder: "Painter",
      bankName: "Example Bank",
      bankPassbook: "passbook.jpg",
    },
  };

  assert.equal(isPainterKycEligible(approvedPainter), true);
  assert.equal(
    isPainterKycEligible({
      ...approvedPainter,
      kyc: { ...approvedPainter.kyc, panImage: "" },
    }),
    false
  );
  assert.equal(
    isPainterKycEligible({ ...approvedPainter, kycStatus: "PENDING" }),
    false
  );
});
