const express = require("express");

const {
  getRewardDashboard,
  getRewardRedemptionRequests,
  updateRewardRedemptionRequest,
  getRewardWallet,
  addPoints,
  deductPoints,
  addCash,
  deductCash,
  getRewardTransactions,
  updateRewardTransaction,
  deleteRewardTransaction,
  approvePoints,
  releaseReward,
  reverseRewardTransaction,
} = require("../../controllers/superadmin/rewardController");
const {
  getProductScanRewards,
  createProductScanReward,
  updateProductScanReward,
  deleteProductScanReward,
} = require("../../controllers/superadmin/productScanRewardController");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const router = express.Router();
const rewardAdmin = [authMiddleware, roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT")];

// Reward Dashboard
router.get("/dashboard", ...rewardAdmin, getRewardDashboard);

// Reward Wallet
router.get("/wallet/:userId", ...rewardAdmin, getRewardWallet);
router.get(
  "/redemptions",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  getRewardRedemptionRequests
);
router.patch(
  "/redemptions/:source/:id/action",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  updateRewardRedemptionRequest
);

// Reward Points
router.post("/points/add", ...rewardAdmin, addPoints);
router.post("/points/deduct", ...rewardAdmin, deductPoints);

// Cash Rewards
router.post("/cash/add", ...rewardAdmin, addCash);
router.post("/cash/deduct", ...rewardAdmin, deductCash);

// Product Scan Rewards
router.get(
  "/product-scan",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  getProductScanRewards
);
router.post(
  "/product-scan",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  createProductScanReward
);
router.put(
  "/product-scan/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  updateProductScanReward
);
router.delete(
  "/product-scan/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  deleteProductScanReward
);

// Reward Transactions / Ledger
router.get("/transactions", ...rewardAdmin, getRewardTransactions);
router.post(
  "/transactions/:id/approve",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  approvePoints
);
router.post(
  "/transactions/:id/release",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  releaseReward
);
router.post(
  "/transactions/:id/reverse",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  reverseRewardTransaction
);

router.put(
  "/transactions/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  updateRewardTransaction
);

router.delete(
  "/transactions/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  deleteRewardTransaction
);

module.exports = router;