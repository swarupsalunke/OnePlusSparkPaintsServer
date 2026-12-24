const mongoose = require("mongoose");
const RewardTransaction = require("../models/superadmin/RewardTransaction");
const RewardWallet = require("../models/superadmin/RewardWallet");
const User = require("../models/superadmin/User");
const {
  getActivePainterTiers,
  getPainterTierRewardsDue,
} = require("./painterLoyaltyTiers");

const isPainterKycEligible = (user) => {
  const kyc = user?.kyc || {};
  return Boolean(
    user?.role === "PAINTER" &&
      user?.status === "ACTIVE" &&
      user?.kycStatus === "APPROVED" &&
      /^\d{12}$/.test(String(kyc.aadhaarNumber || "").trim()) &&
      kyc.aadhaarImage &&
      /^[A-Z]{5}\d{4}[A-Z]$/.test(
        String(kyc.panNumber || "").trim().toUpperCase()
      ) &&
      kyc.panImage &&
      String(kyc.bankAccountNumber || "").trim() &&
      /^[A-Z]{4}0[A-Z0-9]{6}$/.test(
        String(kyc.ifscCode || "").trim().toUpperCase()
      ) &&
      String(kyc.accountHolder || "").trim() &&
      String(kyc.bankName || "").trim() &&
      (kyc.bankPassbook || kyc.cancelledChequeImage)
  );
};

const creditPainterTierRewards = async (painterId) => {
  const session = await mongoose.startSession();
  let creditedTiers = [];

  try {
    await session.withTransaction(async () => {
      creditedTiers = [];
      const userQuery = User.findOne({
        _id: painterId,
        role: "PAINTER",
        status: "ACTIVE",
      })
        .select("role status kycStatus kyc");
      const userQueryWithSession =
        typeof userQuery.session === "function"
          ? userQuery.session(session)
          : userQuery;
      const user = await (
        typeof userQueryWithSession.lean === "function"
          ? userQueryWithSession.lean()
          : userQueryWithSession
      );

      if (!isPainterKycEligible(user)) return;

      const walletQuery = RewardWallet.findOne({
        user: painterId,
        userType: "PAINTER",
      });
      const walletQueryWithSession =
        typeof walletQuery.session === "function"
          ? walletQuery.session(session)
          : walletQuery;
      const wallet = await (
        typeof walletQueryWithSession.lean === "function"
          ? walletQueryWithSession.lean()
          : walletQueryWithSession
      );
      const tiers = await getActivePainterTiers(session);
      const dueTiers = getPainterTierRewardsDue(
        tiers,
        wallet?.currentPoints || 0
      );

      for (const tier of dueTiers) {
        const alreadyCredited = await RewardTransaction.exists({
          user: painterId,
          loyaltyTier: tier._id,
        }).session(session);
        if (alreadyCredited) continue;

        const cashAmount = Number(tier.cashReward);
        await RewardTransaction.create(
          [
            {
              user: painterId,
              userType: "PAINTER",
              rewardType: "CASH",
              transactionType: "ADD",
              cashAmount,
              status: "COMPLETED",
              description: `Loyalty tier reward: ${tier.tierName}`,
              reference: `LOYALTY-TIER-${tier._id}`,
              loyaltyTier: tier._id,
            },
          ],
          { session }
        );
        await RewardWallet.findOneAndUpdate(
          { user: painterId, userType: "PAINTER" },
          {
            $setOnInsert: { user: painterId, userType: "PAINTER" },
            $inc: {
              currentCashBalance: cashAmount,
              lifetimeEarnings: cashAmount,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true, session }
        );
        creditedTiers.push({
          tierId: String(tier._id),
          tierName: tier.tierName,
          cashAmount,
        });
      }
    });

    return creditedTiers;
  } catch (error) {
    if (error.code === 11000) return [];
    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  creditPainterTierRewards,
  isPainterKycEligible,
};
