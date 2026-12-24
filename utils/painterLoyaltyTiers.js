const LoyaltyTier = require("../models/superadmin/loyaltyTierModel");

const getActivePainterTiers = (session) => {
  const now = new Date();
  const query = LoyaltyTier.find({
    applicableTo: "PAINTER",
    status: "ACTIVE",
    $and: [
      { $or: [{ effectiveFrom: null }, { effectiveFrom: { $lte: now } }] },
      { $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }] },
    ],
  }).sort({ level: 1 });
  if (session && typeof query.session === "function") query.session(session);
  return query.lean();
};

const getPainterTierRewardsDue = (tiers, points) =>
  tiers.filter(
    (tier) =>
      Number(points) >= Number(tier.minPoints || 0) &&
      Number(tier.cashReward || 0) > 0
  );

const getPainterTierState = (tiers, currentPoints = 0) => {
  const points = Number(currentPoints) || 0;
  let currentTier = null;

  for (const tier of tiers) {
    if (points >= Number(tier.minPoints || 0)) {
      currentTier = tier;
    }
  }

  const currentIndex = currentTier ? tiers.indexOf(currentTier) : -1;
  const nextTier =
    currentIndex < tiers.length - 1
      ? tiers[currentIndex + 1] || null
      : null;
  const currentTarget = Number(currentTier?.minPoints || 0);
  const nextTierTarget = Number(nextTier?.minPoints || 0);
  const range = nextTierTarget - currentTarget;
  const achievementPercentage = nextTier
    ? range > 0
      ? Math.min(
          100,
          Math.max(0, Math.round(((points - currentTarget) / range) * 100))
        )
      : 0
    : currentTier
      ? 100
      : 0;

  return {
    currentTier,
    nextTier,
    nextTierTarget,
    achievementPercentage,
    pointsNeeded: nextTier ? Math.max(0, nextTierTarget - points) : 0,
  };
};

module.exports = {
  getActivePainterTiers,
  getPainterTierRewardsDue,
  getPainterTierState,
};
