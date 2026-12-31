const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  getDailyTrackingReport,
  getLiveLocations,
} = require("../../controllers/superadmin/salesExecutiveTrackingController");

const router = express.Router();
router.use(authMiddleware, roleMiddleware("SUPER_ADMIN", "DIRECTOR"));
router.get("/live", getLiveLocations);
router.get("/report", getDailyTrackingReport);

module.exports = router;
