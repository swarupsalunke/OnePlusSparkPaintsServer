const RewardWallet = require("../../models/superadmin/RewardWallet");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");

// ==========================================
// GET PAINTER TIER PROGRESS
// GET /api/painter/tier-progress
// ==========================================

const getPainterTierProgress = async (req, res) => {
  try {
    const painterId =
      req.user?._id ||
      req.user?.id ||
      req.user?.userId;

    if (!painterId) {
      return res.status(401).json({
        success: false,
        message: "Painter authentication required",
      });
    }

    // Get painter reward wallet
    const wallet = await RewardWallet.findOne({
      user: painterId,
      userType: "PAINTER",
    }).lean();

    const currentPoints = wallet?.currentPoints || 0;

    // Get active tiers applicable to painters
    const tiers = await getActivePainterTiers();

    if (!tiers.length) {
      return res.status(200).json({
        success: true,
        progress: {
          currentTier: "-",
          currentPoints,
          nextTier: "-",
          nextTierTarget: 0,
          achievementPercentage: 0,
          pointsNeeded: 0,
        },
        milestones: [],
      });
    }

    const {
      currentTier,
      nextTier,
      nextTierTarget,
      achievementPercentage,
      pointsNeeded,
    } = getPainterTierState(tiers, currentPoints);

    // Calculate milestone progress
    const milestones = tiers.map((tier) => {
      let percentage = 0;

      if (currentPoints >= tier.minPoints) {
        percentage = 100;
      }

      return {
        tier: tier.tierName,
        level: tier.level,
        percentage,
      };
    });

    return res.status(200).json({
      success: true,

      progress: {
        currentTier:
          currentTier?.tierName || "-",

        currentPoints,

        nextTier:
          nextTier?.tierName || "-",

        nextTierTarget,

        achievementPercentage,

        pointsNeeded,
      },

      milestones,
    });
  } catch (error) {
    console.error(
      "Get Painter Tier Progress Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch tier progress",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterTierProgress,
};