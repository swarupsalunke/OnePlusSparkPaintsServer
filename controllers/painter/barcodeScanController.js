const { createHash } = require("crypto");
const mongoose = require("mongoose");
const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");
const PainterProfile = require("../../models/painter/PainterProfile");
const Product = require("../../models/superadmin/Product");
const TokenPointConfiguration = require("../../models/superadmin/TokenPointConfiguration");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const User = require("../../models/superadmin/User");
const recordUserActivity = require("../../utils/recordUserActivity");
const painterTierRewardService = require("../../utils/painterTierRewardService");
const { findTokenPointConfiguration } = require("../../utils/tokenPointConfigurations");

const getProductDetails = (product) => ({
  id: product._id,
  productName: product.productName,
  sku: product.sku,
  barcode: product.barcode,
  category: product.category,
  subCategory: product.subCategory,
  brand: product.brand,
  packingSize: product.packingSize,
  mrp: product.mrp,
});

const findPreviousReward = async (painterId, code, rewardType) => RewardTransaction.findOne({
  user: painterId,
  userType: "PAINTER",
  rewardType,
  transactionType: "ADD",
  reference: code,
}).sort({ createdAt: -1 });

// POST /api/painter/barcode-scan
const verifyBarcodeScan = async (req, res) => {
  let session;

  try {
    const painterId = req.user?._id || req.user?.id || req.user?.userId;

    if (!painterId) {
      return res.status(401).json({
        success: false,
        message: "Painter authentication required",
      });
    }

    const { scanCode, scanType } = req.body || {};
    if (typeof scanCode !== "string" || !scanCode.trim() || !scanType) {
      return res.status(400).json({
        success: false,
        message: "scanCode and scanType are required",
      });
    }

    if (!["QR", "BARCODE"].includes(scanType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid scan type",
      });
    }

    const painter = await User.findOne({ _id: painterId, role: "PAINTER" })
      .select("status");
    if (!painter || painter.status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        message: "Active painter account required",
      });
    }

    const code = scanCode.trim();
    const existingScan = await PainterBarcodeScan.findOne({
      painter: painterId,
      scanCode: code,
      scanStatus: "VALID",
    });
    const product = await Product.findOne({
      barcode: code,
      status: "ACTIVE",
    });

    if (existingScan) {
      const duplicateScan = await PainterBarcodeScan.create({
        painter: painterId,
        scanCode: code,
        scanType,
        scanStatus: "DUPLICATE",
      });
      const rewardTransaction = product
        ? await findPreviousReward(painterId, code, "POINTS")
        : null;
      const cashTransaction = product
        ? await findPreviousReward(painterId, code, "CASH")
        : null;

      return res.status(200).json({
        success: true,
        scanStatus: "DUPLICATE",
        message: "This code has already been scanned",
        scan: duplicateScan,
        product: product ? getProductDetails(product) : null,
        rewardPoints: rewardTransaction?.points || 0,
        cashReward: cashTransaction?.cashAmount || 0,
      });
    }

    if (!product) {
      const invalidScan = await PainterBarcodeScan.create({
        painter: painterId,
        scanCode: code,
        scanType,
        scanStatus: "INVALID",
      });

      return res.status(200).json({
        success: true,
        scanStatus: "INVALID",
        message: "Invalid barcode. Product could not be verified.",
        scan: invalidScan,
        product: null,
        rewardPoints: 0,
        cashReward: 0,
      });
    }

    const configurations = await TokenPointConfiguration.find({ isActive: true }).lean();
    const configuration = findTokenPointConfiguration(
      product.productName,
      product.packingSize,
      configurations
    );
    const rewardPoints = Number(configuration?.painterPoints || 0);
    const dealerRewardPoints = Number(configuration?.dealerPoints || 0);
    const cashReward = Number(configuration?.painterCashback || 0);
    const dealerCashReward = Number(configuration?.dealerCashback || 0);
    let dealer = null;

    if (configuration) {
      const profile = await PainterProfile.findOne({ painterId })
        .select("registrationSource")
        .lean();
      const linkedDealerId = profile?.registrationSource?.type === "DEALER"
        ? profile.registrationSource.referenceId
        : null;

      if (!mongoose.isValidObjectId(linkedDealerId)) {
        return res.status(409).json({
          success: false,
          message: "A linked dealer is required for the configured barcode rewards",
        });
      }

      dealer = await User.findOne({ _id: linkedDealerId, role: "DEALER" })
        .select("status");
      if (!dealer || dealer.status !== "ACTIVE") {
        return res.status(409).json({
          success: false,
          message: "An active linked dealer is required for the configured barcode rewards",
        });
      }
    }

    session = await mongoose.startSession();
    let scan;
    await session.withTransaction(async () => {
      const rewardKey = createHash("sha256")
        .update(`${painterId}:${code}`)
        .digest("hex");
      const [createdScan] = await PainterBarcodeScan.create([{
        painter: painterId,
        scanCode: code,
        scanType,
        scanStatus: "VALID",
        rewardKey,
      }], { session });
      scan = createdScan;

      if (configuration) {
        const walletCredits = [
          {
            user: painterId,
            userType: "PAINTER",
            points: rewardPoints,
            cashback: cashReward,
          },
        ];
        if (dealer) {
          walletCredits.push({
            user: dealer._id,
            userType: "DEALER",
            points: dealerRewardPoints,
            cashback: dealerCashReward,
          });
        }

        for (const credit of walletCredits) {
          await RewardWallet.findOneAndUpdate(
            { user: credit.user, userType: credit.userType },
            {
              $setOnInsert: {
                user: credit.user,
                userType: credit.userType,
              },
              $inc: {
                currentPoints: credit.points,
                currentCashBalance: credit.cashback,
                lifetimeEarnings: credit.points + credit.cashback,
              },
            },
            {
              upsert: true,
              new: true,
              setDefaultsOnInsert: true,
              session,
            }
          );
        }

        const transactions = walletCredits.map((credit) => ({
          user: credit.user,
          userType: credit.userType,
          rewardType: "POINTS",
          transactionType: "ADD",
          points: credit.points,
          cashAmount: 0,
          status: "COMPLETED",
          description: `Product scan points: ${product.productName} (${product.packingSize})`,
          reference: code,
        }));

        for (const credit of walletCredits) {
          if (credit.cashback > 0) {
            transactions.push({
              user: credit.user,
              userType: credit.userType,
              rewardType: "CASH",
              transactionType: "ADD",
              points: 0,
              cashAmount: credit.cashback,
              status: "COMPLETED",
              description: `Product scan cashback: ${product.productName} (${product.packingSize})`,
              reference: code,
            });
          }
        }

        await RewardTransaction.insertMany(transactions, { session });
      }
    });

    if (rewardPoints > 0) {
      await painterTierRewardService.creditPainterTierRewards(painterId);
    }

    await recordUserActivity({
      userId: painterId,
      role: "PAINTER",
      activityType: "PAINTER_QR_SCAN",
      referenceId: scan._id,
      metadata: {
        scanType,
        scanCode: code,
        productId: product._id,
        productName: product.productName,
      },
    });

    return res.status(200).json({
      success: true,
      scanStatus: "VALID",
      message: "Barcode scanned and verified successfully",
      scan,
      product: getProductDetails(product),
      rewardPoints,
      dealerRewardPoints,
      cashReward,
      dealerCashReward,
    });
  } catch (error) {
    if (error.code === 11000) {
      try {
        const painterId = req.user?._id || req.user?.id || req.user?.userId;
        const code = String(req.body?.scanCode || "").trim();
        const existingScan = await PainterBarcodeScan.findOne({
          painter: painterId,
          scanCode: code,
          scanStatus: "VALID",
        });
        if (existingScan) {
          const product = await Product.findOne({ barcode: code, status: "ACTIVE" });
          const duplicateScan = await PainterBarcodeScan.create({
            painter: existingScan.painter,
            scanCode: existingScan.scanCode,
            scanType: req.body?.scanType,
            scanStatus: "DUPLICATE",
          });
          const rewardTransaction = product
            ? await findPreviousReward(painterId, code, "POINTS")
            : null;
          const cashTransaction = product
            ? await findPreviousReward(painterId, code, "CASH")
            : null;

          return res.status(200).json({
            success: true,
            scanStatus: "DUPLICATE",
            message: "This code has already been scanned",
            scan: duplicateScan,
            product: product ? getProductDetails(product) : null,
            rewardPoints: rewardTransaction?.points || 0,
            cashReward: cashTransaction?.cashAmount || 0,
          });
        }
      } catch (duplicateError) {
        console.error("Barcode duplicate scan recovery error:", duplicateError);
      }
    }

    console.error("Barcode scan verification error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify barcode scan",
      error: error.message,
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

module.exports = {
  verifyBarcodeScan,
};
