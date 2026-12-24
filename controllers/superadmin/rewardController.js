const mongoose = require("mongoose");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const User = require("../../models/superadmin/User");
const RedemptionRequest = require("../../models/painter/RedemptionRequest");
const DealerRewardRedemption = require("../../models/dealer/DealerRewardRedemption");
const { creditPainterTierRewards } = require("../../utils/painterTierRewardService");

// Get Reward Dashboard
const getRewardDashboard = async (req, res) => {
  try {
    const wallets = await RewardWallet.find()
      .populate("user", "name email mobile role territory")
      .sort({ updatedAt: -1 });

    const transactions = await RewardTransaction.find()
      .populate("user", "name email mobile role territory")
      .sort({ createdAt: -1 });

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const thisMonthTransactions = transactions.filter(
      (transaction) => new Date(transaction.createdAt) >= monthStart
    );

    const totalPoints = wallets.reduce(
      (sum, wallet) => sum + wallet.currentPoints,
      0
    );

    const totalCash = wallets.reduce(
      (sum, wallet) => sum + wallet.currentCashBalance,
      0
    );

    const lifetimeEarnings = wallets.reduce(
      (sum, wallet) => sum + wallet.lifetimeEarnings,
      0
    );

    const redeemedAmount = wallets.reduce(
      (sum, wallet) => sum + wallet.redeemedAmount,
      0
    );

    const pendingPoints = transactions
      .filter(
        (transaction) =>
          transaction.rewardType === "POINTS" &&
          transaction.transactionType === "ADD" &&
          transaction.status === "PENDING"
      )
      .reduce((sum, transaction) => sum + transaction.points, 0);

    const pointsIssued = thisMonthTransactions
      .filter(
        (transaction) =>
          transaction.rewardType === "POINTS" &&
          transaction.transactionType === "ADD" &&
          ["COMPLETED", "RELEASED"].includes(transaction.status)
      )
      .reduce((sum, transaction) => sum + transaction.points, 0);

    const cashIssued = thisMonthTransactions
      .filter(
        (transaction) =>
          transaction.rewardType === "CASH" &&
          transaction.transactionType === "ADD" &&
          ["COMPLETED", "RELEASED"].includes(transaction.status)
      )
      .reduce((sum, transaction) => sum + transaction.cashAmount, 0);

    const pointsRedeemed = thisMonthTransactions
      .filter(
        (transaction) =>
          transaction.rewardType === "POINTS" &&
          transaction.transactionType === "DEDUCT" &&
          transaction.status === "COMPLETED"
      )
      .reduce((sum, transaction) => sum + transaction.points, 0);

    const cashRedeemed = thisMonthTransactions
      .filter(
        (transaction) =>
          transaction.rewardType === "CASH" &&
          transaction.transactionType === "DEDUCT" &&
          transaction.status === "COMPLETED"
      )
      .reduce((sum, transaction) => sum + transaction.cashAmount, 0);

    res.status(200).json({
      success: true,
      summary: {
        totalPoints,
        totalCash,
        lifetimeEarnings,
        redeemedAmount,
        pendingRewards: pendingPoints,
        pointsRedeemed,
        cashRedeemed,
        pointsIssued,
        cashIssued,
      },
      wallets,
      transactions,
    });
  } catch (error) {
    console.error("Get reward dashboard error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch reward dashboard",
      error: error.message,
    });
  }
};

const getRewardRedemptionRequests = async (req, res) => {
  try {
    const [painterRequests, dealerRequests] = await Promise.all([
      RedemptionRequest.find()
        .populate("painter", "name email mobile territory")
        .sort({ createdAt: -1 })
        .lean(),
      DealerRewardRedemption.find()
        .populate("dealer", "name email mobile territory")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const requests = [
      ...painterRequests.map((request) => ({
        ...request,
        source: "PAINTER",
        user: request.painter,
        requestId: request.requestId,
        amount: Number(request.requestedAmount || 0),
        status: String(request.status || "").toUpperCase(),
      })),
      ...dealerRequests.map((request) => ({
        ...request,
        source: "DEALER",
        user: request.dealer,
        requestId: request.redemptionId,
        amount:
          request.rewardType === "POINTS"
            ? Number(request.points || 0)
            : Number(request.cashAmount || 0),
        status: String(request.status || "").replaceAll(" ", "_").toUpperCase(),
      })),
    ].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));

    return res.status(200).json({ success: true, requests });
  } catch (error) {
    console.error("Get reward redemption requests error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch reward redemption requests",
    });
  }
};

const updateRewardRedemptionRequest = async (req, res) => {
  const { source, id } = req.params;
  const action = String(req.body.action || "").toUpperCase();
  const Model =
    source === "PAINTER"
      ? RedemptionRequest
      : source === "DEALER"
        ? DealerRewardRedemption
        : null;

  if (!Model || !mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "A valid redemption source and request ID are required",
    });
  }

  if (!["APPROVE", "REJECT", "PROCESS", "COMPLETE"].includes(action)) {
    return res.status(400).json({
      success: false,
      message: "Unsupported redemption action",
    });
  }

  const session = await mongoose.startSession();
  try {
    let updatedRequest;

    await session.withTransaction(async () => {
      const request = await Model.findById(id).session(session);
      if (!request) {
        const error = new Error("Redemption request not found");
        error.statusCode = 404;
        throw error;
      }

      const currentStatus = String(request.status)
        .toUpperCase()
        .replace(/ /g, "_");
      const nextStatuses = {
        APPROVE: {
          allowed: ["PENDING", "UNDER_VERIFICATION"],
          status: "APPROVED",
        },
        REJECT: {
          allowed: ["PENDING", "UNDER_VERIFICATION", "APPROVED"],
          status: "REJECTED",
        },
        PROCESS: {
          allowed: ["APPROVED"],
          status: "PROCESSED",
        },
        COMPLETE: {
          allowed: ["PROCESSED"],
          status: "COMPLETED",
        },
      };
      const transition = nextStatuses[action];

      if (!transition.allowed.includes(currentStatus)) {
        const error = new Error(`Cannot ${action.toLowerCase()} a ${currentStatus.toLowerCase()} request`);
        error.statusCode = 409;
        throw error;
      }

      if (action === "PROCESS") {
        const userId = source === "PAINTER" ? request.painter : request.dealer;
        const userType = source;
        const amount =
          source === "PAINTER"
            ? Number(request.requestedAmount)
            : request.rewardType === "POINTS"
              ? Number(request.points)
              : Number(request.cashAmount);
        const balanceField =
          request.rewardType === "POINTS" ? "currentPoints" : "currentCashBalance";
        const wallet = await RewardWallet.findOne({
          user: userId,
          userType,
        }).session(session);

        if (!wallet) {
          const error = new Error("Reward wallet not found");
          error.statusCode = 404;
          throw error;
        }
        if (!Number.isFinite(amount) || amount <= 0 || wallet[balanceField] < amount) {
          const error = new Error("Insufficient wallet balance for this redemption");
          error.statusCode = 409;
          throw error;
        }

        wallet[balanceField] -= amount;
        if (request.rewardType === "CASH") {
          wallet.redeemedAmount += amount;
        }
        await wallet.save({ session });

        const requestId =
          source === "PAINTER" ? request.requestId : request.redemptionId;
        await RewardTransaction.create(
          [
            {
              user: userId,
              userType,
              rewardType: request.rewardType,
              transactionType: "DEDUCT",
              points: request.rewardType === "POINTS" ? amount : 0,
              cashAmount: request.rewardType === "CASH" ? amount : 0,
              status: "COMPLETED",
              description: `Redemption processed: ${requestId}`,
              reference: requestId,
            },
          ],
          { session }
        );
      }

      request.status =
        source === "PAINTER"
          ? transition.status
          : transition.status
              .toLowerCase()
              .replace(/_/g, " ")
              .replace(/\b\w/g, (letter) => letter.toUpperCase());
      await request.save({ session });
      updatedRequest = request;
    });

    return res.status(200).json({
      success: true,
      message:
        action === "PROCESS"
          ? "Redemption processed and wallet balance deducted"
          : {
              APPROVE: "Redemption request approved",
              REJECT: "Redemption request rejected",
              COMPLETE: "Redemption marked completed",
            }[action],
      request: updatedRequest,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Update reward redemption request error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update redemption request",
    });
  } finally {
    await session.endSession();
  }
};


// Get Wallet
const getRewardWallet = async (req, res) => {
  try {
    const { userId } = req.params;

    const wallet = await RewardWallet.findOne({
      user: userId,
    }).populate("user", "name email mobile role");

    if (!wallet) {
      return res.status(404).json({
        success: false,
        message: "Reward wallet not found",
      });
    }

    res.status(200).json({
      success: true,
      wallet,
    });
  } catch (error) {
    console.error("Get reward wallet error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch reward wallet",
      error: error.message,
    });
  }
};


// Add Points
const addPoints = async (req, res) => {
  try {
    const {
      userId,
      points,
      description,
      reference,
      status = "COMPLETED",
    } = req.body;
    const amount = Number(points);

    if (
      !userId ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !["PENDING", "COMPLETED"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid user, positive points amount, and supported status are required",
      });
    }

    const user = await User.findById(userId);

    if (!user || !["DEALER", "PAINTER"].includes(user.role)) {
      return res.status(404).json({
        success: false,
        message: "Dealer or Painter not found",
      });
    }

    let wallet = await RewardWallet.findOne({
      user: userId,
    });

    if (!wallet) {
      wallet = await RewardWallet.create({
        user: userId,
        userType: user.role,
      });
    }

    if (status === "COMPLETED") {
      wallet.currentPoints += amount;
      wallet.lifetimeEarnings += amount;
    } else {
      wallet.pendingRewards += amount;
    }

    await wallet.save();

    const transaction = await RewardTransaction.create({
      user: userId,
      userType: user.role,
      rewardType: "POINTS",
      transactionType: "ADD",
      points: amount,
      status,
      description,
      reference,
    });

    if (user.role === "PAINTER" && status === "COMPLETED") {
      await creditPainterTierRewards(userId);
    }

    res.status(201).json({
      success: true,
      message: "Points added successfully",
      wallet,
      transaction,
    });
  } catch (error) {
    console.error("Add points error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to add points",
      error: error.message,
    });
  }
};


// Deduct Points
const deductPoints = async (req, res) => {
  try {
    const { userId, points, description, reference } = req.body;
    const amount = Number(points);

    if (!userId || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid user and positive points amount are required",
      });
    }

    const wallet = await RewardWallet.findOne({
      user: userId,
    });

    if (!wallet) {
      return res.status(404).json({
        success: false,
        message: "Reward wallet not found",
      });
    }

    if (wallet.currentPoints < amount) {
      return res.status(400).json({
        success: false,
        message: "Insufficient points",
      });
    }

    const user = await User.findById(userId);

    wallet.currentPoints -= amount;

    await wallet.save();

    const transaction = await RewardTransaction.create({
      user: userId,
      userType: user.role,
      rewardType: "POINTS",
      transactionType: "DEDUCT",
      points: amount,
      status: "COMPLETED",
      description,
      reference,
    });

    res.status(200).json({
      success: true,
      message: "Points deducted successfully",
      wallet,
      transaction,
    });
  } catch (error) {
    console.error("Deduct points error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to deduct points",
      error: error.message,
    });
  }
};


// Add Cash
const addCash = async (req, res) => {
  try {
    const {
      userId,
      cashAmount,
      description,
      reference,
      status = "COMPLETED",
    } = req.body;
    const amount = Number(cashAmount);

    if (
      !userId ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !["PENDING", "COMPLETED"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid user, positive cash amount, and supported status are required",
      });
    }

    const user = await User.findById(userId);

    if (!user || !["DEALER", "PAINTER"].includes(user.role)) {
      return res.status(404).json({
        success: false,
        message: "Dealer or Painter not found",
      });
    }

    let wallet = await RewardWallet.findOne({
      user: userId,
    });

    if (!wallet) {
      wallet = await RewardWallet.create({
        user: userId,
        userType: user.role,
      });
    }

    if (status === "COMPLETED") {
      wallet.currentCashBalance += amount;
      wallet.lifetimeEarnings += amount;
    } else {
      wallet.pendingRewards += amount;
    }

    await wallet.save();

    const transaction = await RewardTransaction.create({
      user: userId,
      userType: user.role,
      rewardType: "CASH",
      transactionType: "ADD",
      cashAmount: amount,
      status,
      description,
      reference,
    });

    res.status(201).json({
      success: true,
      message: "Cash reward added successfully",
      wallet,
      transaction,
    });
  } catch (error) {
    console.error("Add cash error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to add cash reward",
      error: error.message,
    });
  }
};


// Deduct Cash
const deductCash = async (req, res) => {
  try {
    const { userId, cashAmount, description, reference } = req.body;
    const amount = Number(cashAmount);

    if (!userId || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid user and positive cash amount are required",
      });
    }

    const wallet = await RewardWallet.findOne({
      user: userId,
    });

    if (!wallet) {
      return res.status(404).json({
        success: false,
        message: "Reward wallet not found",
      });
    }

    if (wallet.currentCashBalance < amount) {
      return res.status(400).json({
        success: false,
        message: "Insufficient cash balance",
      });
    }

    const user = await User.findById(userId);

    wallet.currentCashBalance -= amount;

    await wallet.save();

    const transaction = await RewardTransaction.create({
      user: userId,
      userType: user.role,
      rewardType: "CASH",
      transactionType: "DEDUCT",
      cashAmount: amount,
      status: "COMPLETED",
      description,
      reference,
    });

    res.status(200).json({
      success: true,
      message: "Cash reward deducted successfully",
      wallet,
      transaction,
    });
  } catch (error) {
    console.error("Deduct cash error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to deduct cash reward",
      error: error.message,
    });
  }
};


// Get Reward Transactions
const getRewardTransactions = async (req, res) => {
  try {
    const { userId, userType, rewardType, status } = req.query;

    const filter = {};

    if (userId) filter.user = userId;
    if (userType) filter.userType = userType;
    if (rewardType) filter.rewardType = rewardType;
    if (status) filter.status = status;

    const transactions = await RewardTransaction.find(filter)
      .populate("user", "name email mobile role")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: transactions.length,
      transactions,
    });
  } catch (error) {
    console.error("Get reward transactions error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch reward transactions",
      error: error.message,
    });
  }
};

const approvePoints = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid transaction ID" });
    }

    const transaction = await RewardTransaction.findById(id);
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Reward transaction not found" });
    }
    if (
      transaction.rewardType !== "POINTS" ||
      transaction.transactionType !== "ADD" ||
      transaction.status !== "PENDING"
    ) {
      return res.status(409).json({
        success: false,
        message: "Only pending points additions can be approved",
      });
    }

    transaction.status = "APPROVED";
    await transaction.save();

    return res.status(200).json({
      success: true,
      message: "Points approved and ready to release",
      transaction,
    });
  } catch (error) {
    console.error("Approve points error:", error);
    return res.status(500).json({ success: false, message: "Failed to approve points" });
  }
};

const releaseReward = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid transaction ID" });
    }

    const transaction = await RewardTransaction.findById(id);
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Reward transaction not found" });
    }
    const canRelease =
      transaction.transactionType === "ADD" &&
      ((transaction.rewardType === "POINTS" && transaction.status === "APPROVED") ||
        (transaction.rewardType === "CASH" &&
          ["PENDING", "APPROVED"].includes(transaction.status)));

    if (!canRelease) {
      return res.status(409).json({
        success: false,
        message:
          transaction.rewardType === "POINTS"
            ? "Only approved points additions can be released"
            : "Only pending or approved cash additions can be released",
      });
    }

    let wallet = await RewardWallet.findOne({ user: transaction.user });
    if (!wallet) {
      wallet = await RewardWallet.create({
        user: transaction.user,
        userType: transaction.userType,
      });
    }

    if (transaction.rewardType === "POINTS") {
      wallet.currentPoints += transaction.points;
      wallet.lifetimeEarnings += transaction.points;
    } else {
      wallet.currentCashBalance += transaction.cashAmount;
      wallet.lifetimeEarnings += transaction.cashAmount;
    }

    wallet.pendingRewards = Math.max(
      0,
      wallet.pendingRewards -
        (transaction.rewardType === "POINTS"
          ? transaction.points
          : transaction.cashAmount)
    );
    transaction.status = "RELEASED";

    await wallet.save();
    await transaction.save();

    if (
      transaction.rewardType === "POINTS" &&
      transaction.userType === "PAINTER"
    ) {
      await creditPainterTierRewards(transaction.user);
    }

    return res.status(200).json({
      success: true,
      message: "Reward released to the wallet",
      transaction,
      wallet,
    });
  } catch (error) {
    console.error("Release reward error:", error);
    return res.status(500).json({ success: false, message: "Failed to release reward" });
  }
};

const reverseRewardTransaction = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid transaction ID" });
    }

    const transaction = await RewardTransaction.findById(id);
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Reward transaction not found" });
    }
    if (
      transaction.transactionType === "REVERSE" ||
      transaction.status === "REVERSED"
    ) {
      return res.status(409).json({
        success: false,
        message: "This transaction has already been reversed",
      });
    }

    const wallet = await RewardWallet.findOne({ user: transaction.user });
    if (!wallet) {
      return res.status(404).json({ success: false, message: "Reward wallet not found" });
    }

    const isCreditedAddition =
      transaction.transactionType === "ADD" &&
      ["COMPLETED", "RELEASED"].includes(transaction.status);
    const isCompletedDeduction =
      transaction.transactionType === "DEDUCT" &&
      transaction.status === "COMPLETED";
    if (!isCreditedAddition && !isCompletedDeduction) {
      return res.status(409).json({
        success: false,
        message: "Only completed or released transactions can be reversed",
      });
    }

    const amount =
      transaction.rewardType === "POINTS"
        ? transaction.points
        : transaction.cashAmount;
    const balanceField =
      transaction.rewardType === "POINTS"
        ? "currentPoints"
        : "currentCashBalance";

    if (isCreditedAddition && wallet[balanceField] < amount) {
      return res.status(409).json({
        success: false,
        message: "The wallet no longer has enough balance to reverse this reward",
      });
    }

    wallet[balanceField] += isCompletedDeduction ? amount : -amount;
    transaction.status = "REVERSED";
    await wallet.save();
    await transaction.save();

    const reversal = await RewardTransaction.create({
      user: transaction.user,
      userType: transaction.userType,
      rewardType: transaction.rewardType,
      transactionType: "REVERSE",
      points: transaction.rewardType === "POINTS" ? amount : 0,
      cashAmount: transaction.rewardType === "CASH" ? amount : 0,
      status: "REVERSED",
      description: `Reversal of transaction ${transaction._id}`,
      reference: String(transaction._id),
    });

    return res.status(200).json({
      success: true,
      message: "Reward transaction reversed",
      transaction,
      reversal,
      wallet,
    });
  } catch (error) {
    console.error("Reverse reward transaction error:", error);
    return res.status(500).json({ success: false, message: "Failed to reverse reward transaction" });
  }
};

const updateRewardTransaction = async (req, res) => {
  try {
    const { id } = req.params;
    const { description, reference } = req.body;

    const transaction = await RewardTransaction.findById(id);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Reward transaction not found",
      });
    }

    if (
      req.body.userId !== undefined ||
      req.body.userType !== undefined ||
      req.body.points !== undefined ||
      req.body.cashAmount !== undefined ||
      req.body.status !== undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "Financial fields are immutable; use approve, release, or reverse actions",
      });
    }

    if (description !== undefined) {
      transaction.description = description;
    }

    if (reference !== undefined) {
      transaction.reference = reference;
    }

    await transaction.save();

    return res.status(200).json({
      success: true,
      message: "Reward transaction updated successfully",
      transaction,
    });

  } catch (error) {
    console.error("Update reward transaction error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update reward transaction",
      error: error.message,
    });
  }
};

// Delete Reward Transaction
const deleteRewardTransaction = async (req, res) => {
  try {
    const { id } = req.params;

    const transaction = await RewardTransaction.findById(id);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Reward transaction not found",
      });
    }

    if (!["PENDING", "APPROVED"].includes(transaction.status)) {
      return res.status(409).json({
        success: false,
        message: "Completed rewards must be reversed instead of deleted",
      });
    }

    const wallet = await RewardWallet.findOne({ user: transaction.user });
    if (wallet && transaction.transactionType === "ADD") {
      wallet.pendingRewards = Math.max(
        0,
        wallet.pendingRewards -
          (transaction.rewardType === "POINTS"
            ? transaction.points
            : transaction.cashAmount)
      );
      await wallet.save();
    }

    await RewardTransaction.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Reward transaction deleted successfully",
    });
  } catch (error) {
    console.error("Delete reward transaction error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete reward transaction",
      error: error.message,
    });
  }
};


module.exports = {
  getRewardDashboard,
  getRewardRedemptionRequests,
  updateRewardRedemptionRequest,
  getRewardWallet,
  addPoints,
  deductPoints,
  addCash,
  deductCash,
  getRewardTransactions,
  approvePoints,
  releaseReward,
  reverseRewardTransaction,
  updateRewardTransaction,
  deleteRewardTransaction
};