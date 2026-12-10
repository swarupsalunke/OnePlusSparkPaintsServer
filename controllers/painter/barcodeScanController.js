const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");
const Product = require("../../models/superadmin/Product");
const ProductScanReward = require("../../models/superadmin/ProductScanReward");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const recordUserActivity = require("../../utils/recordUserActivity");

// POST /api/painter/barcode-scan
const verifyBarcodeScan = async (req, res) => {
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

    const { scanCode, scanType } = req.body || {};

    if (!scanCode || !scanType) {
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

    const code = scanCode.trim();

    // Check whether this code was already scanned
    const existingScan = await PainterBarcodeScan.findOne({
      painter: painterId,
      scanCode: code,
      scanStatus: "VALID",
    });

    // Find product using barcode
    const product = await Product.findOne({
      barcode: code,
      status: "ACTIVE",
    });

    // If code was already scanned
    if (existingScan) {
      const duplicateScan = await PainterBarcodeScan.create({
        painter: painterId,
        scanCode: code,
        scanType,
        scanStatus: "DUPLICATE",
      });

      let rewardPoints = 0;

      if (product) {
        const rewardTransaction = await RewardTransaction.findOne({
          user: painterId,
          userType: "PAINTER",
          rewardType: "POINTS",
          transactionType: "ADD",
          reference: code,
        }).sort({ createdAt: -1 });

        rewardPoints = rewardTransaction?.points || 0;
      }

      const cashTransaction = product
        ? await RewardTransaction.findOne({
          user: painterId,
          userType: "PAINTER",
          rewardType: "CASH",
          transactionType: "ADD",
          reference: code,
        }).sort({ createdAt: -1 })
        : null;

      return res.status(200).json({
        success: true,
        scanStatus: "DUPLICATE",
        message: "This code has already been scanned",
        scan: duplicateScan,
        product: product
          ? {
            id: product._id,
            productName: product.productName,
            sku: product.sku,
            barcode: product.barcode,
            category: product.category,
            subCategory: product.subCategory,
            brand: product.brand,
            packingSize: product.packingSize,
            mrp: product.mrp,
          }
          : null,
        rewardPoints,
        cashReward: cashTransaction?.cashAmount || 0,
      });
    }

    // If barcode does not belong to an active product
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

    // Find reward transaction linked with this barcode
    const rewardTransaction = await RewardTransaction.findOne({
      user: painterId,
      userType: "PAINTER",
      rewardType: "POINTS",
      transactionType: "ADD",
      reference: code,
    }).sort({ createdAt: -1 });

    const rewardPoints = rewardTransaction?.points || 0;
    const productScanReward = await ProductScanReward.findOne({
      product: product._id,
    });
    const cashReward = productScanReward?.cashbackAmount || 0;

    // Create valid scan
    const scan = await PainterBarcodeScan.create({
      painter: painterId,
      scanCode: code,
      scanType,
      scanStatus: "VALID",
    });

    if (cashReward > 0) {
      let rewardWallet = await RewardWallet.findOne({ user: painterId });

      if (!rewardWallet) {
        rewardWallet = new RewardWallet({
          user: painterId,
          userType: "PAINTER",
          currentCashBalance: cashReward,
          lifetimeEarnings: cashReward,
        });
      } else {
        rewardWallet.currentCashBalance += cashReward;
        rewardWallet.lifetimeEarnings += cashReward;
      }

      await rewardWallet.save();
      await RewardTransaction.create({
        user: painterId,
        userType: "PAINTER",
        rewardType: "CASH",
        transactionType: "ADD",
        cashAmount: cashReward,
        status: "COMPLETED",
        description: `Product scan cashback: ${product.productName} (${product.packingSize})`,
        reference: code,
      });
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
      product: {
        id: product._id,
        productName: product.productName,
        sku: product.sku,
        barcode: product.barcode,
        category: product.category,
        subCategory: product.subCategory,
        brand: product.brand,
        packingSize: product.packingSize,
        mrp: product.mrp,
      },
      rewardPoints,
      cashReward,
    });
  } catch (error) {
    console.error("Barcode scan verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to verify barcode scan",
      error: error.message,
    });
  }
};

module.exports = {
  verifyBarcodeScan,
};