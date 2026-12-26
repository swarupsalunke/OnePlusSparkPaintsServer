const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");
const Product = require("../../models/superadmin/Product");
const QR = require("../../models/superadmin/QR");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const TokenRedemption = require("../../models/superadmin/TokenRedemption");

// GET /api/painter/scan-history
const getPainterScanHistory = async (req, res) => {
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

    const [scans, tokenRedemptions] = await Promise.all([
      PainterBarcodeScan.find({ painter: painterId }).sort({ createdAt: -1 }),
      TokenRedemption.find({ painter: painterId }).sort({ scannedAt: -1 }),
    ]);

    const history = await Promise.all(
      scans.map(async (scan) => {
        const [product, qr, pointsTransaction, cashTransaction] =
          await Promise.all([
            Product.findOne({ barcode: scan.scanCode }).select("productName"),
            QR.findOne({ qrCode: scan.scanCode })
              .populate("product", "productName")
              .select("product"),
            RewardTransaction.findOne({
              user: painterId,
              userType: "PAINTER",
              rewardType: "POINTS",
              transactionType: "ADD",
              reference: scan.scanCode,
            }).sort({ createdAt: -1 }),
            RewardTransaction.findOne({
              user: painterId,
              userType: "PAINTER",
              rewardType: "CASH",
              transactionType: "ADD",
              reference: scan.scanCode,
            }).sort({ createdAt: -1 }),
          ]);

        let status = "Invalid";

        if (scan.scanStatus === "VALID") {
          status = "Success";
        } else if (scan.scanStatus === "DUPLICATE") {
          status = "Duplicate";
        }

        return {
          id: scan._id,
          dateTime: scan.createdAt,
          product: product?.productName || qr?.product?.productName || "-",
          code: scan.scanCode,
          rewardPoints: pointsTransaction?.points || 0,
          cashReward: cashTransaction?.cashAmount || 0,
          status,
        };
      })
    );

    history.push(...tokenRedemptions.map((redemption) => ({
      id: `token-redemption-${redemption._id}`,
      dateTime: redemption.scannedAt,
      product: redemption.productName,
      code: redemption.tokenId,
      rewardPoints: redemption.painterPoints,
      cashReward: redemption.painterCashback,
      status: "Success",
    })));
    history.sort((left, right) => new Date(right.dateTime) - new Date(left.dateTime));

    return res.status(200).json({
      success: true,
      history,
    });
  } catch (error) {
    console.error("Painter scan history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch scan history",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterScanHistory,
};