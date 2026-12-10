const express = require("express");

const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
    getPainterRewardDashboard,
} = require("../../controllers/painter/painterRewardDashboardController");

/* =====================================================
   GET PAINTER REWARD DASHBOARD
   ===================================================== */

router.get(
    "/",
    authMiddleware,
    roleMiddleware("PAINTER"),
    getPainterRewardDashboard
);

module.exports = router;