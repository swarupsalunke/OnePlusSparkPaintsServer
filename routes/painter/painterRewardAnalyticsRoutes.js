const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRewardAnalytics,
} = require("../../controllers/painter/painterRewardAnalyticsController");

// GET /api/painter/reward-analytics
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRewardAnalytics
);

module.exports = router;