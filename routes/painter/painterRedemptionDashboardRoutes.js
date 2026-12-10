const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterRedemptionDashboard,
} = require("../../controllers/painter/painterRedemptionDashboardController");

// GET /api/painter/redemption-dashboard
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterRedemptionDashboard
);

module.exports = router;