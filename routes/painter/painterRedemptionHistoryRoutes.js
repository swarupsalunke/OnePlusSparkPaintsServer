const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRedemptionHistory,
} = require("../../controllers/painter/painterRedemptionHistoryController");

// GET /api/painter/redemption-history
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRedemptionHistory
);

module.exports = router;