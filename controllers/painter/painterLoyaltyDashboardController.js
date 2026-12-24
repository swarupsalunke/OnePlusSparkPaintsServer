const RewardWallet = require("../../models/superadmin/RewardWallet");
const User = require("../../models/superadmin/User");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");
const {
  creditPainterTierRewards,
  isPainterKycEligible,
} = require("../../utils/painterTierRewardService");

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

    await creditPainterTierRewards(painterId);

    const user = await User.findOne({
      _id: painterId,
      role: "PAINTER",
    })
      .select("status kycStatus kyc")
      .lean();
    const payoutEligible = isPainterKycEligible(user);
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
          currentTierId: null,
          currentPoints,
          nextTier: "-",
          nextTierTarget: 0,
          achievementPercentage: 0,
          tierProgress: 0,
          payoutEligible,
          kycStatus: user?.kycStatus || "NOT_SUBMITTED",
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
        currentTierId: currentTier?._id ? String(currentTier._id) : null,
        currentPoints,
        nextTier: nextTier?.tierName || "-",
        nextTierTarget,
        achievementPercentage,
        tierProgress: achievementPercentage,
        payoutEligible,
        kycStatus: user?.kycStatus || "NOT_SUBMITTED",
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
        cashReward: tier.cashReward,
        giftReward: tier.giftReward,
        giftImageUrl: tier.giftImageUrl || "",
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