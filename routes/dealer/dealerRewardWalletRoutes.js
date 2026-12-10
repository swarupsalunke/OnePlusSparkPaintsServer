const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  getDealerRewardWallet,
  getDealerRewardTransactions,
} = require("../../controllers/dealer/dealerRewardWalletController");

const router = express.Router();

router.use(authMiddleware, roleMiddleware("DEALER"));
router.get("/", getDealerRewardWallet);
router.get("/transactions", getDealerRewardTransactions);

module.exports = router;
