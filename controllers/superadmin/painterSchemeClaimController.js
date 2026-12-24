const mongoose = require("mongoose");
const PainterSchemeClaim = require("../../models/painter/PainterSchemeClaim");
const PainterProfile = require("../../models/painter/PainterProfile");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const { creditPainterTierRewards } = require("../../utils/painterTierRewardService");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const User = require("../../models/superadmin/User");

const createError = (statusCode, message) =>
  Object.assign(new Error(message), { statusCode });

exports.getPainterSchemeClaims = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};

    if (status) {
      if (!["PENDING", "APPROVED", "REJECTED"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid claim status",
        });
      }
      filter.status = status;
    }

    const claims = await PainterSchemeClaim.find(filter)
      .populate("painter", "name userId email mobile kycStatus status")
      .populate("scheme", "schemeId schemeName schemeType")
      .populate("reviewedBy", "name userId")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: claims.length,
      claims,
    });
  } catch (error) {
    console.error("Get painter scheme claims for review error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch painter scheme claims",
    });
  }
};

exports.reviewPainterSchemeClaim = async (req, res) => {
  let session;

  try {
    session = await mongoose.startSession();
    const { action, note = "" } = req.body || {};
    const reviewerId = req.user?.userId || req.user?._id || req.user?.id;

    if (!mongoose.isValidObjectId(reviewerId)) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required",
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid scheme claim ID",
      });
    }

    if (!["APPROVE", "REJECT"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be APPROVE or REJECT",
      });
    }

    if (typeof note !== "string" || note.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Review note must be 1000 characters or fewer",
      });
    }

    let reviewedClaim;
    await session.withTransaction(async () => {
      const claim = await PainterSchemeClaim.findById(req.params.id).session(
        session
      );
      if (!claim) {
        throw createError(404, "Scheme claim not found");
      }
      if (claim.status !== "PENDING") {
        throw createError(409, "Only pending claims can be reviewed");
      }

      if (action === "APPROVE") {
        const [painter, profile] = await Promise.all([
          User.findById(claim.painter)
            .select("role status isManuallyInactive kycStatus")
            .session(session)
            .lean(),
          PainterProfile.findOne({ painterId: claim.painter })
            .select("_id")
            .session(session)
            .lean(),
        ]);
        if (
          !painter ||
          painter.role !== "PAINTER" ||
          painter.status !== "ACTIVE" ||
          painter.isManuallyInactive ||
          !profile
        ) {
          throw createError(
            409,
            "The painter account is no longer active and registered"
          );
        }
        if (
          claim.eligibilityRequirement === "KYC_APPROVED" &&
          painter.kycStatus !== "APPROVED"
        ) {
          throw createError(409, "Painter KYC is no longer approved");
        }

        if (claim.rewardType !== "DISCOUNT") {
          let wallet = await RewardWallet.findOne({
            user: claim.painter,
          }).session(session);
          if (wallet && wallet.userType !== "PAINTER") {
            throw createError(
              409,
              "Painter reward wallet has an invalid user type"
            );
          }

          if (!wallet) {
            wallet = new RewardWallet({
              user: claim.painter,
              userType: "PAINTER",
              currentPoints: 0,
              currentCashBalance: 0,
              lifetimeEarnings: 0,
            });
          }

          if (claim.rewardType === "POINTS") {
            wallet.currentPoints += claim.rewardAmount;
          } else if (claim.rewardType === "CASH") {
            wallet.currentCashBalance += claim.rewardAmount;
          } else {
            throw createError(409, "Claim contains an unsupported reward type");
          }
          wallet.lifetimeEarnings += claim.rewardAmount;
          await wallet.save({ session });

          const [transaction] = await RewardTransaction.create(
            [
              {
                user: claim.painter,
                userType: "PAINTER",
                rewardType: claim.rewardType,
                transactionType: "ADD",
                points: claim.rewardType === "POINTS" ? claim.rewardAmount : 0,
                cashAmount: claim.rewardType === "CASH" ? claim.rewardAmount : 0,
                status: "COMPLETED",
                description: `Approved painter scheme claim: ${claim.scheme}`,
                reference: `SCHEME-CLAIM-${claim._id}`,
                schemeClaim: claim._id,
              },
            ],
            { session }
          );
          claim.rewardTransaction = transaction._id;
        }
      }

      claim.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
      claim.reviewedBy = reviewerId;
      claim.reviewedAt = new Date();
      claim.history.push({
        status: claim.status,
        actor: reviewerId,
        note: note.trim(),
      });
      await claim.save({ session });
      reviewedClaim = claim;
    });

    if (
      action === "APPROVE" &&
      reviewedClaim.rewardType === "POINTS"
    ) {
      await creditPainterTierRewards(reviewedClaim.painter);
    }

    return res.status(200).json({
      success: true,
      message:
        action === "APPROVE"
          ? reviewedClaim.rewardType === "DISCOUNT"
            ? "Discount entitlement approved; no wallet credit was made"
            : "Claim approved and reward credited"
          : "Claim rejected; no reward was credited",
      claim: reviewedClaim,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: error.keyPattern?.schemeClaim
          ? "This claim has already been processed"
          : "A concurrent wallet update occurred; retry this review",
      });
    }

    console.error("Review painter scheme claim error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to review painter scheme claim",
    });
  } finally {
    if (session) await session.endSession();
  }
};
