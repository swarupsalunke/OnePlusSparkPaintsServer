const test = require("node:test");
const assert = require("node:assert/strict");
const { getPainterTierState } = require("../utils/painterLoyaltyTiers");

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
