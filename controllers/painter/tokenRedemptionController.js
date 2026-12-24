const mongoose = require("mongoose");
const GeneratedToken = require("../../models/superadmin/GeneratedToken");
const PainterProfile = require("../../models/painter/PainterProfile");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const TokenRedemption = require("../../models/superadmin/TokenRedemption");
const User = require("../../models/superadmin/User");
const { creditPainterTierRewards } = require("../../utils/painterTierRewardService");

const redemptionError = (status, message, scanStatus = "INVALID") => {
  const error = new Error(message);
  error.status = status;
  error.scanStatus = scanStatus;
  return error;
};

const redeemToken = async (req, res) => {
  const painterId = req.user?.userId || req.user?.id || req.user?._id;
  const tokenId = String(req.body?.tokenId || req.body?.scanCode || "").trim();
  if (!painterId || !mongoose.isValidObjectId(painterId)) {
    return res.status(401).json({ success: false, message: "Painter authentication required" });
  }
  if (!tokenId) {
    return res.status(400).json({ success: false, message: "Token ID is required" });
  }

  let session;
  try {
    const painter = await User.findOne({ _id: painterId, role: "PAINTER" }).select("name mobile status");
    if (!painter || painter.status !== "ACTIVE") {
      return res.status(403).json({ success: false, message: "Active painter account required" });
    }
    const token = await GeneratedToken.findOne({ tokenId });
    if (!token) {
      return res.status(404).json({ success: false, scanStatus: "INVALID", message: "Token not found" });
    }
    if (token.status === "Used") {
      return res.status(409).json({ success: false, scanStatus: "DUPLICATE", message: "Token has already been used" });
    }
    if (token.status === "Blocked") {
      return res.status(403).json({ success: false, scanStatus: "INVALID", message: "Token is blocked" });
    }
    if (token.status === "Expired" || token.expiresAt <= new Date()) {
      if (token.status === "Not Used") {
        await GeneratedToken.updateOne(
          { _id: token._id, status: "Not Used" },
          { $set: { status: "Expired" } }
        );
      }
      return res.status(400).json({ success: false, scanStatus: "INVALID", message: "Token has expired" });
    }
    if (token.status !== "Not Used") {
      return res.status(409).json({ success: false, scanStatus: "INVALID", message: "Token is not redeemable" });
    }

    const profile = await PainterProfile.findOne({ painterId })
      .select("registrationSource")
      .lean();
    const linkedDealerId = profile?.registrationSource?.type === "DEALER"
      ? profile.registrationSource.referenceId
      : "";
    if (!mongoose.isValidObjectId(linkedDealerId)) {
      return res.status(409).json({
        success: false,
        scanStatus: "INVALID",
        message: "No linked dealer is configured for this painter",
      });
    }
    const dealer = await User.findOne({ _id: linkedDealerId, role: "DEALER" })
      .select("name mobile status");
    if (!dealer || dealer.status !== "ACTIVE") {
      return res.status(409).json({
        success: false,
        scanStatus: "INVALID",
        message: "The linked dealer account is unavailable",
      });
    }

    session = await mongoose.startSession();
    let responseData;
    await session.withTransaction(async () => {
      const currentToken = await GeneratedToken.findOneAndUpdate(
        {
          _id: token._id,
          status: "Not Used",
          expiresAt: { $gt: new Date() },
        },
        {
          $set: {
            status: "Used",
            scannedAt: new Date(),
            painter: painter._id,
            dealer: dealer._id,
          },
        },
        { new: true, session }
      );
      if (!currentToken) {
        const error = new Error("Token claim failed");
        error.code = "TOKEN_CLAIM_CONFLICT";
        throw error;
      }

      const walletUpdates = [
        {
          user: painter._id,
          userType: "PAINTER",
          points: currentToken.painterPoints,
          cash: currentToken.painterCashback,
        },
        {
          user: dealer._id,
          userType: "DEALER",
          points: currentToken.dealerPoints,
          cash: currentToken.dealerCashback,
        },
      ];
      for (const reward of walletUpdates) {
        await RewardWallet.findOneAndUpdate(
          { user: reward.user, userType: reward.userType },
          {
            $setOnInsert: { user: reward.user, userType: reward.userType },
            $inc: {
              currentPoints: reward.points,
              currentCashBalance: reward.cash,
              lifetimeEarnings: reward.points + reward.cash,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true, session }
        );
      }

      const rewardTransactions = [
        {
          user: painter._id,
          userType: "PAINTER",
          rewardType: "POINTS",
          transactionType: "ADD",
          points: currentToken.painterPoints,
          cashAmount: 0,
          status: "COMPLETED",
          description: `Token reward: ${currentToken.productName} (${currentToken.bucketSize})`,
          reference: currentToken.tokenId,
        },
        {
          user: dealer._id,
          userType: "DEALER",
          rewardType: "POINTS",
          transactionType: "ADD",
          points: currentToken.dealerPoints,
          cashAmount: 0,
          status: "COMPLETED",
          description: `Linked painter token reward: ${currentToken.productName} (${currentToken.bucketSize})`,
          reference: currentToken.tokenId,
        },
      ];
      if (currentToken.painterCashback > 0) {
        rewardTransactions.push({
          user: painter._id,
          userType: "PAINTER",
          rewardType: "CASH",
          transactionType: "ADD",
          points: 0,
          cashAmount: currentToken.painterCashback,
          status: "COMPLETED",
          description: `Token cashback: ${currentToken.productName} (${currentToken.bucketSize})`,
          reference: currentToken.tokenId,
        });
      }
      if (currentToken.dealerCashback > 0) {
        rewardTransactions.push({
          user: dealer._id,
          userType: "DEALER",
          rewardType: "CASH",
          transactionType: "ADD",
          points: 0,
          cashAmount: currentToken.dealerCashback,
          status: "COMPLETED",
          description: `Linked painter token cashback: ${currentToken.productName} (${currentToken.bucketSize})`,
          reference: currentToken.tokenId,
        });
      }
      await RewardTransaction.insertMany(rewardTransactions, { session });

      const [redemption] = await TokenRedemption.create(
        [{
          token: currentToken._id,
          tokenId: currentToken.tokenId,
          product: currentToken.product,
          productName: currentToken.productName,
          bucketSize: currentToken.bucketSize,
          painter: painter._id,
          painterName: painter.name,
          painterMobile: painter.mobile || "",
          dealer: dealer._id,
          dealerName: dealer.name,
          dealerMobile: dealer.mobile || "",
          painterPoints: currentToken.painterPoints,
          dealerPoints: currentToken.dealerPoints,
          tokenCash: currentToken.tokenCash || currentToken.totalCashback || 0,
          painterCashback: currentToken.painterCashback,
          dealerCashback: currentToken.dealerCashback,
          scannedAt: currentToken.scannedAt,
          status: "COMPLETED",
        }],
        { session }
      );
      responseData = {
        token: currentToken,
        redemption,
        product: {
          id: currentToken.product,
          productName: currentToken.productName,
          packingSize: currentToken.bucketSize,
        },
      };
    });

    await creditPainterTierRewards(painter._id);

    return res.status(200).json({
      success: true,
      scanStatus: "VALID",
      message: "Token redeemed; painter and linked dealer rewards were credited",
      ...responseData,
      rewardPoints: responseData.token.painterPoints,
      cashReward: responseData.token.painterCashback,
      dealerRewardPoints: responseData.token.dealerPoints,
      dealerCashReward: responseData.token.dealerCashback,
    });
  } catch (error) {
    if (error.code === "TOKEN_CLAIM_CONFLICT") {
      try {
        const currentToken = await GeneratedToken.findOne({ tokenId })
          .select("status expiresAt");
        if (!currentToken) {
          return res.status(404).json({
            success: false,
            scanStatus: "INVALID",
            message: "Token not found",
          });
        }
        if (currentToken.status === "Used") {
          return res.status(409).json({
            success: false,
            scanStatus: "DUPLICATE",
            message: "Token has already been used",
          });
        }
        if (currentToken.status === "Blocked") {
          return res.status(403).json({
            success: false,
            scanStatus: "INVALID",
            message: "Token is blocked",
          });
        }
        if (currentToken.status === "Expired" || currentToken.expiresAt <= new Date()) {
          if (currentToken.status === "Not Used") {
            await GeneratedToken.updateOne(
              { _id: currentToken._id, status: "Not Used", expiresAt: { $lte: new Date() } },
              { $set: { status: "Expired" } }
            );
          }
          return res.status(400).json({
            success: false,
            scanStatus: "INVALID",
            message: "Token has expired",
          });
        }
        return res.status(409).json({
          success: false,
          scanStatus: "INVALID",
          message: "Token is no longer redeemable",
        });
      } catch (stateError) {
        console.error("Token claim state lookup failed:", stateError);
        return res.status(500).json({
          success: false,
          scanStatus: "INVALID",
          message: "Unable to verify token status; no rewards were credited",
        });
      }
    }
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        scanStatus: error.scanStatus,
        message: error.message,
      });
    }
    console.error("Token redemption error:", error);
    if (error.hasErrorLabel?.("TransientTransactionError") || error.code === 112) {
      const currentToken = await GeneratedToken.findOne({ tokenId }).select("status");
      if (currentToken?.status === "Used") {
        return res.status(409).json({
          success: false,
          scanStatus: "DUPLICATE",
          message: "Token has already been used",
        });
      }
    }
    return res.status(500).json({
      success: false,
      scanStatus: "INVALID",
      message: "Token redemption failed; no rewards were credited",
    });
  } finally {
    if (session) await session.endSession();
  }
};

module.exports = { redeemToken };
