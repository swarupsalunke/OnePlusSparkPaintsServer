const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const PainterProfile = require("../../models/painter/PainterProfile");
const Store = require("../../models/superadmin/Store");
const User = require("../../models/superadmin/User");
const Scheme = require("../../models/superadmin/schemeModel");
const PainterScan = require("../../models/painter/PainterScan");
const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");

// ==========================================
// GET PAINTER DASHBOARD
// GET /api/painter/dashboard
// ==========================================

const getPainterDashboard = async (req, res) => {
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

    // ==========================================
    // PAINTER
    // ==========================================

    const painter = await User.findById(painterId).select(
      "name userId email mobile role profilePicture status kycStatus"
    );

    if (!painter) {
      return res.status(404).json({
        success: false,
        message: "Painter not found",
      });
    }

    // ==========================================
    // REWARD WALLET
    // ==========================================

    const [wallet, profile] = await Promise.all([
      RewardWallet.findOne({
        user: painterId,
        userType: "PAINTER",
      }),
      PainterProfile.findOne({ painterId })
        .select("registrationSource")
        .lean(),
    ]);

    const source = profile?.registrationSource || {};
    let registrationSource = {
      type: source.type || "UNKNOWN",
      label: "Not assigned",
      name: source.name || "",
      identifier: "",
      location: "",
    };

    if (["STORE", "FRANCHISE"].includes(source.type) && source.referenceId) {
      const store = await Store.findOne({
        _id: source.referenceId,
        isDraft: { $ne: true },
      }).select("storeName storeCode ownershipType address city").lean();
      const isFranchise = source.type === "FRANCHISE" ||
        store?.ownershipType === "FRANCHISE_OWNED";
      registrationSource = {
        type: isFranchise ? "FRANCHISE" : "STORE",
        label: isFranchise ? "Franchise" : "Store",
        name: store?.storeName || source.name || "",
        identifier: source.channelCode || store?.storeCode || "",
        location: [store?.address, store?.city].filter(Boolean).join(", "),
      };
    } else if (source.type === "DEALER" && source.referenceId) {
      const dealer = await User.findOne({
        _id: source.referenceId,
        role: "DEALER",
      }).select("name userId").lean();
      registrationSource = {
        type: "DEALER",
        label: "Dealer",
        name: source.name || dealer?.name || "",
        identifier: source.channelCode || dealer?.userId || "",
        location: "",
      };
    } else if (source.type === "SALES_EXECUTIVE" && source.referenceId) {
      const salesExecutive = await User.findOne({
        _id: source.referenceId,
        role: "SALES_EXECUTIVE",
      }).select("name userId").lean();
      registrationSource = {
        type: "SALES_EXECUTIVE",
        label: "Sales Executive",
        name: source.name || salesExecutive?.name || "",
        identifier: source.channelCode || salesExecutive?.userId || "",
        location: "",
      };
    } else if (source.type && source.type !== "UNKNOWN") {
      registrationSource = {
        ...registrationSource,
        label: source.type.replaceAll("_", " "),
      };
    }

    const totalRewardPoints =
      wallet?.currentPoints || 0;

    const totalCashRewards =
      wallet?.currentCashBalance || 0;

    const pendingRewards =
      wallet?.pendingRewards || 0;

    // ==========================================
    // PRODUCT SCANS
    // ==========================================

    const [legacyProductScans, barcodeProductScans] =
      await Promise.all([
        PainterScan.countDocuments({
          painter: painterId,
          scanStatus: "VALID",
        }),
        PainterBarcodeScan.countDocuments({
          painter: painterId,
          scanStatus: "VALID",
        }),
      ]);
    const productScans =
      legacyProductScans + barcodeProductScans;

    // ==========================================
    // RECENT REWARD TRANSACTIONS
    // ==========================================

    const transactions =
      await RewardTransaction.find({
        user: painterId,
        userType: "PAINTER",
      })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();

    // ==========================================
    // LATEST REWARD
    // ==========================================

    const latestReward = transactions.length
      ? transactions[0]
      : null;

    // ==========================================
    // MONTHLY REWARD SUMMARY
    // Last 6 Months
    // ==========================================

    const now = new Date();

    const monthlyStartDate = new Date(
      now.getFullYear(),
      now.getMonth() - 5,
      1
    );

    const monthlyEndDate = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      1
    );

    const monthlyTransactions =
      await RewardTransaction.find({
        user: painterId,
        userType: "PAINTER",
        rewardType: "POINTS",
        transactionType: "ADD",
        status: {
          $in: ["APPROVED", "RELEASED", "COMPLETED"],
        },
        createdAt: {
          $gte: monthlyStartDate,
          $lt: monthlyEndDate,
        },
      })
        .sort({ createdAt: 1 })
        .lean();

    // ==========================================
    // CREATE LAST 6 MONTHS
    // ==========================================

    const monthlyRewardSummary = [];

    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(
        now.getFullYear(),
        now.getMonth() - i,
        1
      );

      const year = monthDate.getFullYear();
      const monthIndex = monthDate.getMonth();

      const monthName =
        monthDate.toLocaleString("en-US", {
          month: "short",
        });

      const monthPoints =
        monthlyTransactions
          .filter((transaction) => {
            const transactionDate = new Date(
              transaction.createdAt
            );

            return (
              transactionDate.getFullYear() === year &&
              transactionDate.getMonth() ===
                monthIndex
            );
          })
          .reduce(
            (total, transaction) =>
              total +
              Number(transaction.points || 0),
            0
          );

      monthlyRewardSummary.push({
        month: monthName,
        year,
        points: monthPoints,
        current:
          year === now.getFullYear() &&
          monthIndex === now.getMonth(),
      });
    }

    // ==========================================
    // CALCULATE CHART PERCENTAGE
    // ==========================================

    const maxMonthlyPoints = Math.max(
      ...monthlyRewardSummary.map(
        (item) => item.points
      ),
      1
    );

    monthlyRewardSummary.forEach((item) => {
      item.percentage = Math.round(
        (item.points / maxMonthlyPoints) * 100
      );
    });

    // ==========================================
    // ACTIVE SCHEMES
    // ==========================================

    const activeSchemes =
      await Scheme.find({
        applicableTo: {
          $in: ["PAINTERS", "BOTH"],
        },
        status: "ACTIVE",
      })
        .sort({ createdAt: -1 })
        .lean();

    // ==========================================
    // RESPONSE
    // ==========================================

    return res.status(200).json({
      success: true,

      painter: {
        id: painter._id,
        name: painter.name,
        userId: painter.userId,
        email: painter.email,
        mobile: painter.mobile,
        role: painter.role,
        profilePicture:
          painter.profilePicture,
        kycStatus: painter.kycStatus || "NOT_SUBMITTED",
        accountStatus: painter.status || "ACTIVE",
        registrationSource,
      },

      summary: {
        totalRewardPoints,
        totalCashRewards,
        pendingRewards,
        productScans,
      },

      latestReward,

      monthlyRewardSummary,

      recentRewards: transactions,

      activeSchemes,
    });
  } catch (error) {
    console.error(
      "Get painter dashboard error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch painter dashboard",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterDashboard,
};