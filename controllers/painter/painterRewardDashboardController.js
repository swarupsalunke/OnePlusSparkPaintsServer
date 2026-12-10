const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");

const CREDIT_TRANSACTION_TYPES = new Set(["ADD", "APPROVE", "RELEASE"]);
const POSTED_STATUSES = new Set(["RELEASED", "COMPLETED"]);
const PENDING_STATUSES = new Set(["PENDING", "APPROVED"]);

/* =====================================================
   GET PAINTER REWARD DASHBOARD
   ===================================================== */

const getPainterRewardDashboard = async (req, res) => {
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

    /* =====================================================
       GET PAINTER WALLET
    ===================================================== */

    const wallet = await RewardWallet.findOne({
      user: painterId,
      userType: "PAINTER",
    }).lean();

    /* =====================================================
       GET PAINTER REWARD TRANSACTIONS
    ===================================================== */

    const transactions = await RewardTransaction.find({
      user: painterId,
      userType: "PAINTER",
    })
      .sort({ createdAt: -1 })
      .lean();

    /* =====================================================
       SUMMARY
    ===================================================== */

    const lifetimePointsEarned = transactions
      .filter(
        (transaction) =>
          transaction.rewardType === "POINTS" &&
          CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
          POSTED_STATUSES.has(transaction.status)
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.points) || 0),
        0
      );
    const lifetimeCashEarned = transactions
      .filter(
        (transaction) =>
          transaction.rewardType === "CASH" &&
          CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
          POSTED_STATUSES.has(transaction.status)
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.cashAmount) || 0),
        0
      );
    const pendingCreditCount = transactions.filter(
      (transaction) =>
        CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
        PENDING_STATUSES.has(transaction.status)
    ).length;

    const summary = {
      availablePoints: wallet?.currentPoints || 0,
      cashRewards: wallet?.currentCashBalance || 0,
      pendingRewards: wallet?.pendingRewards || 0,
      lifetimeRewards: wallet?.lifetimeEarnings || 0,
      pendingCreditCount,
      lifetimePointsEarned,
      lifetimeCashEarned,
    };

    /* =====================================================
       MONTHLY REWARDS COLLECTED
       Last 6 Months
    ===================================================== */

    const monthlyRewardsMap = {};

    const now = new Date();

    for (let i = 5; i >= 0; i--) {
      const date = new Date(
        now.getFullYear(),
        now.getMonth() - i,
        1
      );

      const key = `${date.getFullYear()}-${String(
        date.getMonth() + 1
      ).padStart(2, "0")}`;

      monthlyRewardsMap[key] = {
        month: date.toLocaleString("en-US", {
          month: "short",
        }),
        value: 0,
      };
    }

    transactions.forEach((transaction) => {
      if (!transaction.createdAt) return;

      const transactionDate = new Date(transaction.createdAt);

      const key = `${transactionDate.getFullYear()}-${String(
        transactionDate.getMonth() + 1
      ).padStart(2, "0")}`;

      if (!monthlyRewardsMap[key]) return;

      /*
        Rewards Collected is calculated from credited points.
        Only completed/approved/released reward transactions
        are included.
      */

      if (
        transaction.rewardType !== "POINTS" ||
        !CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) ||
        !POSTED_STATUSES.has(transaction.status)
      ) {
        return;
      }

      const points = Number(transaction.points) || 0;

      monthlyRewardsMap[key].value += points;
    });

    const monthlyRewards = Object.values(monthlyRewardsMap);

    /* =====================================================
       REWARD SPLIT
    ===================================================== */

    let pointsTotal = 0;
    let cashTotal = 0;
    let pendingTotal = 0;

    transactions.forEach((transaction) => {
      if (
        !["ADD", "APPROVE", "RELEASE"].includes(
          transaction.transactionType
        )
      ) {
        return;
      }

      if (PENDING_STATUSES.has(transaction.status)) {
        pendingTotal += 1;
        return;
      }

      if (POSTED_STATUSES.has(transaction.status)) {
        if (transaction.rewardType === "POINTS") {
          pointsTotal += 1;
        }

        if (transaction.rewardType === "CASH") {
          cashTotal += 1;
        }
      }
    });

    const splitTotal =
      pointsTotal + cashTotal + pendingTotal;

    const rewardSplit = {
      points:
        splitTotal > 0
          ? Number(((pointsTotal / splitTotal) * 100).toFixed(2))
          : 0,

      cash:
        splitTotal > 0
          ? Number(((cashTotal / splitTotal) * 100).toFixed(2))
          : 0,

      pending:
        splitTotal > 0
          ? Number(((pendingTotal / splitTotal) * 100).toFixed(2))
          : 0,
    };

    /* =====================================================
       RESPONSE
    ===================================================== */

    return res.status(200).json({
      success: true,
      summary,
      monthlyRewards,
      rewardSplit,
    });
  } catch (error) {
    console.error(
      "Get Painter Reward Dashboard Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch reward dashboard data",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterRewardDashboard,
};