const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRedeemRewards,
  createPainterRedemptionRequest,
} = require("../../controllers/painter/painterRedeemRewardsController");

router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRedeemRewards
);

router.post(
  "/request",
  authMiddleware,
  roleMiddleware("PAINTER"),
  createPainterRedemptionRequest
);

module.exports = router;