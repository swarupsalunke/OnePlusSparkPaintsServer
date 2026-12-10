const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRewardWallet,
} = require("../../controllers/painter/painterRewardWalletController");

// GET /api/painter/reward-wallet
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRewardWallet
);

module.exports = router;