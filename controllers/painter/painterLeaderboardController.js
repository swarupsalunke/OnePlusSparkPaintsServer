const RewardWallet = require("../../models/superadmin/RewardWallet");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");

const getPainterLeaderboard = async (req, res) => {
  try {
    const wallets = await RewardWallet.find({
      userType: "PAINTER",
    })
      .populate("user", "name")
      .sort({ currentPoints: -1 })
      .lean();

    const tiers = await getActivePainterTiers();

    const leaderboard = wallets.map((wallet, index) => {
      const points = Number(wallet.currentPoints || 0);

      const { currentTier } = getPainterTierState(tiers, points);

      return {
        rank: index + 1,
        painterId: wallet.user?._id || wallet.user,
        painterName: wallet.user?.name || "Painter",
        tier: currentTier?.tierName || "-",
        points,
      };
    });

    return res.status(200).json({
      success: true,
      leaderboard,
    });
  } catch (error) {
    console.error(
      "Get Painter Leaderboard Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch painter leaderboard",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterLeaderboard,
};