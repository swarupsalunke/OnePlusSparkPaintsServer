const RewardWallet = require("../../models/superadmin/RewardWallet");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");

// ==========================================
// GET PAINTER LOYALTY DASHBOARD
// GET /api/painter/loyalty-dashboard
// ==========================================

const getPainterLoyaltyDashboard = async (req, res) => {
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

    const wallet = await RewardWallet.findOne({
      user: painterId,
      userType: "PAINTER",
    }).lean();

    const currentPoints = wallet?.currentPoints || 0;

    const tiers = await getActivePainterTiers();

    if (!tiers.length) {
      return res.status(200).json({
        success: true,
        loyalty: {
          currentTier: "-",
          currentPoints,
          nextTier: "-",
          nextTierTarget: 0,
          achievementPercentage: 0,
          tierProgress: 0,
        },
        tiers: [],
      });
    }

    const {
      currentTier,
      nextTier,
      nextTierTarget,
      achievementPercentage,
    } = getPainterTierState(tiers, currentPoints);

    return res.status(200).json({
      success: true,

      loyalty: {
        currentTier: currentTier?.tierName || "-",
        currentPoints,
        nextTier: nextTier?.tierName || "-",
        nextTierTarget,
        achievementPercentage,
        tierProgress: achievementPercentage,
      },

      tiers: tiers.map((tier) => ({
        id: tier._id,
        tierName: tier.tierName,
        level: tier.level,
        tierType: tier.tierType,
        applicableTo: tier.applicableTo,
        minPoints: tier.minPoints,
        maxPoints: tier.maxPoints,
        minPurchase: tier.minPurchase,
        rewardPointsMultiplier: tier.rewardPointsMultiplier,
        cashbackPercentage: tier.cashbackPercentage,
        benefits: tier.benefits,
        qualificationRules: tier.qualificationRules,
        status: tier.status,
        description: tier.description,
      })),
    });
  } catch (error) {
    console.error(
      "Get Painter Loyalty Dashboard Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch loyalty dashboard",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterLoyaltyDashboard,
};