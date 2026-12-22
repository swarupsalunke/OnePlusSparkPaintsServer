const test = require("node:test");
const assert = require("node:assert/strict");
const { getPainterTierState } = require("../utils/painterLoyaltyTiers");
const { PAINTER_TIERS, DIRECT_CASH_REWARD_CHART, VOICE_OF_PAINTER_MILESTONES } = require("../utils/sparkClubDefaults");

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
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Interior Primer").cash20L, 50);
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Acrylic Interior Primer").cash10L, 50);
  assert.equal(DIRECT_CASH_REWARD_CHART.find((item) => item.product === "Luxury Emulsion").cash20L, 250);
  assert.deepEqual(
    VOICE_OF_PAINTER_MILESTONES.map((item) => item.feedbackCount),
    [5, 25, 50, 100, 250]
  );
});
