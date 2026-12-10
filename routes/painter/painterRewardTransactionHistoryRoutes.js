const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRewardTransactionHistory,
} = require("../../controllers/painter/painterRewardTransactionHistoryController");

// GET /api/painter/reward-transaction-history
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRewardTransactionHistory
);

module.exports = router;