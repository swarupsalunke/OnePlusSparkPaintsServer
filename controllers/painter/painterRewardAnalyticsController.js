const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");

const CREDIT_TRANSACTION_TYPES = new Set([
  "ADD",
  "APPROVE",
  "RELEASE",
]);
const CREDIT_STATUSES = new Set(["RELEASED", "COMPLETED"]);

const getMonthKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

const isPostedCredit = (transaction) =>
  CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
  CREDIT_STATUSES.has(transaction.status);

const getPainterRewardAnalytics = async (req, res) => {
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

    const now = new Date();
    const monthlyStart = new Date(
      now.getFullYear(),
      now.getMonth() - 5,
      1
    );
    const last30DaysStart = new Date(
      now.getTime() - 30 * 24 * 60 * 60 * 1000
    );

    const [transactions, scanRecords] = await Promise.all([
      RewardTransaction.find({
        user: painterId,
        userType: "PAINTER",
        rewardType: "POINTS",
        transactionType: {
          $in: ["ADD", "APPROVE", "RELEASE", "DEDUCT", "REVERSE"],
        },
        createdAt: { $lte: now },
      })
        .select("points transactionType status reference description createdAt")
        .lean(),
      PainterBarcodeScan.find({
        painter: painterId,
        scanStatus: "VALID",
        createdAt: { $gte: monthlyStart, $lte: now },
      })
        .select("scanCode createdAt")
        .lean(),
    ]);

    const monthlyRewards = [];
    const rewardsByMonth = new Map();
    const scansByMonth = new Map();

    for (let offset = 5; offset >= 0; offset -= 1) {
      const monthDate = new Date(
        now.getFullYear(),
        now.getMonth() - offset,
        1
      );
      const key = getMonthKey(monthDate);
      const monthData = {
        month: monthDate.toLocaleString("en-US", { month: "short" }),
        year: monthDate.getFullYear(),
        rewardsEarned: 0,
      };

      monthlyRewards.push(monthData);
      rewardsByMonth.set(key, monthData);
      scansByMonth.set(key, {
        month: monthData.month,
        year: monthData.year,
        scans: 0,
      });
    }

    for (const transaction of transactions) {
      if (!isPostedCredit(transaction) || !transaction.createdAt) {
        continue;
      }

      const date = new Date(transaction.createdAt);
      const month = rewardsByMonth.get(getMonthKey(date));
      if (month) {
        month.rewardsEarned += Number(transaction.points) || 0;
      }
    }

    const scansByCode = new Map();
    for (const scan of scanRecords) {
      const current = scansByCode.get(scan.scanCode);
      if (
        !current ||
        new Date(scan.createdAt) < new Date(current.createdAt)
      ) {
        scansByCode.set(scan.scanCode, scan);
      }
    }

    const scans = Array.from(scansByCode.values());
    for (const scan of scans) {
      const month = scansByMonth.get(getMonthKey(new Date(scan.createdAt)));
      if (month) {
        month.scans += 1;
      }
    }

    const monthlyScans = Array.from(scansByMonth.values());
    const recentScans = scans.filter(
      (scan) => new Date(scan.createdAt) >= last30DaysStart
    );
    const recentScanCodes = new Set(
      recentScans.map((scan) => scan.scanCode)
    );
    const recentScanPoints = transactions
      .filter(
        (transaction) =>
          isPostedCredit(transaction) &&
          transaction.createdAt &&
          new Date(transaction.createdAt) >= last30DaysStart &&
          recentScanCodes.has(transaction.reference)
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.points) || 0),
        0
      );
    const averageRewardPerScan =
      recentScans.length > 0
        ? Number((recentScanPoints / recentScans.length).toFixed(2))
        : 0;

    const totalEarned = transactions
      .filter(isPostedCredit)
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.points) || 0),
        0
      );
    const reversedTransactions = new Set(
      transactions
        .filter(
          (transaction) =>
            transaction.transactionType === "REVERSE" &&
            transaction.status === "REVERSED"
        )
        .map((transaction) => String(transaction.reference))
    );
    const totalRedeemed = transactions
      .filter(
        (transaction) =>
          transaction.transactionType === "DEDUCT" &&
          transaction.status === "COMPLETED" &&
          String(transaction.description || "").startsWith(
            "Redemption processed:"
          ) &&
          !reversedTransactions.has(String(transaction._id))
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.points) || 0),
        0
      );
    const redemptionRate =
      totalEarned > 0
        ? Number(((totalRedeemed / totalEarned) * 100).toFixed(2))
        : 0;

    const bestMonthData = monthlyRewards.reduce(
      (best, current) =>
        current.rewardsEarned > best.rewardsEarned
          ? current
          : best,
      {
        month: "-",
        year: null,
        rewardsEarned: 0,
      }
    );

    return res.status(200).json({
      success: true,
      analytics: {
        monthlyRewards,
        monthlyScans,
        averageRewardPerScan,
        redemptionRate,
        bestMonth: {
          month: bestMonthData.month,
          year: bestMonthData.year,
          rewardsEarned: bestMonthData.rewardsEarned,
        },
      },
    });
  } catch (error) {
    console.error(
      "Get Painter Reward Analytics Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch reward analytics",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterRewardAnalytics,
};
