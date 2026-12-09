const express = require("express");

const {
  getRewardDashboard,
  getRewardWallet,
  addPoints,
  deductPoints,
  addCash,
  deductCash,
  getRewardTransactions,
  updateRewardTransaction,
  deleteRewardTransaction,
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

// Reward Dashboard
router.get("/dashboard", getRewardDashboard);

// Reward Wallet
router.get("/wallet/:userId", getRewardWallet);

// Reward Points
router.post("/points/add", addPoints);
router.post("/points/deduct", deductPoints);

// Cash Rewards
router.post("/cash/add", addCash);
router.post("/cash/deduct", deductCash);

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
router.get("/transactions", getRewardTransactions);

router.put("/transactions/:id", updateRewardTransaction);

router.delete("/transactions/:id", deleteRewardTransaction);

module.exports = router;