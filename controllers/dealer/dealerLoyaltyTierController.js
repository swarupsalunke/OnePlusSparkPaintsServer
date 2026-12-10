const DealerOrder = require("../../models/dealer/DealerOrder");
const LoyaltyTier = require("../../models/superadmin/loyaltyTierModel");

// GET DEALER LOYALTY TIER
const getDealerLoyaltyTier = async (req, res) => {
  try {
    const dealerId = req.user.userId;

    const orders = await DealerOrder.find({
      dealer: dealerId,
      status: { $ne: "Cancelled" },
    }).select("totalAmount");

    const currentPurchase = orders.reduce(
      (total, order) => total + Number(order.totalAmount || 0),
      0
    );

    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1);
    const tiers = await LoyaltyTier.find({
      applicableTo: "DEALER",
      status: "ACTIVE",
      $and: [
        { $or: [{ effectiveFrom: null }, { effectiveFrom: { $lte: endOfToday } }] },
        { $or: [{ effectiveTo: null }, { effectiveTo: { $gte: startOfToday } }] },
      ],
    }).sort({ level: 1 });

    let currentTier = null;

    for (const tier of tiers) {
      if (currentPurchase >= Number(tier.minPurchase || 0)) {
        currentTier = tier;
      }
    }

    const currentIndex = currentTier ? tiers.indexOf(currentTier) : -1;
    const nextTier = tiers[currentIndex + 1] || null;

    let progressPercentage = 0;

    if (nextTier) {
      const currentTarget = Number(currentTier?.minPurchase || 0);
      const nextTarget = Number(nextTier.minPurchase || 0);

      if (nextTarget > currentTarget) {
        progressPercentage =
          ((currentPurchase - currentTarget) /
            (nextTarget - currentTarget)) *
          100;
      }
    } else if (currentTier) {
      progressPercentage = 100;
    }

    progressPercentage = Math.min(
      100,
      Math.max(0, Number(progressPercentage.toFixed(2)))
    );

    const achievementPercentage = currentTier ? 100 : 0;

    res.status(200).json({
      success: true,
      data: {
        currentPurchase,
        tierCount: tiers.length,
        currentTier,
        nextTier,
        progressPercentage,
        achievementPercentage,
      },
    });
  } catch (error) {
    console.error("Get dealer loyalty tier error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch dealer loyalty tier",
      error: error.message,
    });
  }
};

module.exports = {
  getDealerLoyaltyTier,
};