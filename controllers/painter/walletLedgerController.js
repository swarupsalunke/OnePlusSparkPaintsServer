const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");

const CREDIT_TRANSACTION_TYPES = new Set([
  "ADD",
  "APPROVE",
  "RELEASE",
]);
const CREDIT_STATUSES = new Set([
  "RELEASED",
  "COMPLETED",
]);
const DEBIT_STATUSES = new Set(["COMPLETED", "REVERSED"]);

const getPainterWalletLedger = async (req, res) => {
  try {
    const painterId =
      req.user?._id || req.user?.id || req.user?.userId;

    if (!painterId) {
      return res.status(401).json({
        success: false,
        message: "Painter authentication required",
      });
    }

    const [wallet, transactions] = await Promise.all([
      RewardWallet.findOne({
        user: painterId,
        userType: "PAINTER",
      }).lean(),
      RewardTransaction.find({
        user: painterId,
        userType: "PAINTER",
      })
        .sort({ createdAt: 1, _id: 1 })
        .lean(),
    ]);

    const transactionsById = new Map(
      transactions.map((transaction) => [
        String(transaction._id),
        transaction,
      ])
    );
    const reversalsByReference = new Map();
    for (const transaction of transactions) {
      if (
        transaction.transactionType === "REVERSE" &&
        DEBIT_STATUSES.has(transaction.status)
      ) {
        reversalsByReference.set(String(transaction.reference), transaction);
      }
    }

    const getMovement = (transaction) => {
      const sourceTransaction =
        transaction.transactionType === "REVERSE"
          ? transactionsById.get(transaction.reference)
          : null;
      const isReversal = transaction.transactionType === "REVERSE";
      const sourceWasCredit =
        sourceTransaction &&
        CREDIT_TRANSACTION_TYPES.has(sourceTransaction.transactionType);
      let direction = 0;

      if (isReversal && sourceTransaction) {
        direction = sourceWasCredit ? -1 : 1;
      } else if (
        CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
        (CREDIT_STATUSES.has(transaction.status) ||
          (transaction.status === "REVERSED" &&
            reversalsByReference.has(String(transaction._id))))
      ) {
        direction = 1;
      } else if (
        transaction.transactionType === "DEDUCT" &&
        (transaction.status === "COMPLETED" ||
          (transaction.status === "REVERSED" &&
            reversalsByReference.has(String(transaction._id))))
      ) {
        direction = -1;
      }

      if (transaction.rewardType === "POINTS") {
        return {
          points: direction * (Number(transaction.points) || 0),
          cash: 0,
        };
      }
      if (transaction.rewardType === "CASH") {
        return {
          points: 0,
          cash: direction * (Number(transaction.cashAmount) || 0),
        };
      }
      return { points: 0, cash: 0 };
    };

    const netMovement = transactions.reduce(
      (balance, transaction) => {
        const movement = getMovement(transaction);
        balance.points += movement.points;
        balance.cash += movement.cash;
        return balance;
      },
      { points: 0, cash: 0 }
    );
    const lifetimePointsEarned = transactions
      .filter(
        (transaction) =>
          CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
          CREDIT_STATUSES.has(transaction.status) &&
          transaction.rewardType === "POINTS"
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.points) || 0),
        0
      );
    const lifetimeCashEarned = transactions
      .filter(
        (transaction) =>
          CREDIT_TRANSACTION_TYPES.has(transaction.transactionType) &&
          CREDIT_STATUSES.has(transaction.status) &&
          transaction.rewardType === "CASH"
      )
      .reduce(
        (total, transaction) =>
          total + (Number(transaction.cashAmount) || 0),
        0
      );
    const redeemedTotals = transactions
      .filter(
        (transaction) =>
          transaction.transactionType === "DEDUCT" &&
          transaction.status === "COMPLETED" &&
          String(transaction.description || "").startsWith(
            "Redemption processed:"
          ) &&
          !reversalsByReference.has(String(transaction._id))
      )
      .reduce(
        (totals, transaction) => {
          if (transaction.rewardType === "POINTS") {
            totals.points += Number(transaction.points) || 0;
          } else if (transaction.rewardType === "CASH") {
            totals.cash += Number(transaction.cashAmount) || 0;
          }
          return totals;
        },
        { points: 0, cash: 0 }
      );

    let pointsBalance =
      (Number(wallet?.currentPoints) || 0) - netMovement.points;
    let cashBalance =
      (Number(wallet?.currentCashBalance) || 0) - netMovement.cash;

    const ledger = transactions.map((transaction) => {
      const movement = getMovement(transaction);
      pointsBalance += movement.points;
      cashBalance += movement.cash;

      return {
        id: transaction._id,
        date: transaction.createdAt,
        description: transaction.description || "-",
        reference: transaction.reference || "-",
        transactionType: transaction.transactionType,
        status: transaction.status,
        points: movement.points,
        cash: movement.cash,
        pointsBalance,
        cashBalance,
      };
    });

    return res.status(200).json({
      success: true,
      summary: {
        currentPoints: wallet?.currentPoints || 0,
        cashBalance: wallet?.currentCashBalance || 0,
        lifetimeEarned: wallet?.lifetimeEarnings || 0,
        redeemed: wallet?.redeemedAmount || 0,
        lifetimePointsEarned,
        lifetimeCashEarned,
        redeemedPoints: redeemedTotals.points,
        redeemedCash: redeemedTotals.cash,
      },
      ledger,
    });
  } catch (error) {
    console.error("Painter wallet ledger error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch wallet ledger",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterWalletLedger,
};
