const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const registrationUpload = require("../../middleware/registrationUpload");
const {
  getDealerPainterRegistrations,
  createDealerPainterRegistration,
  getDealerPainterRewards,
  getDealerSparkClubDailyReports,
  getDealerPainterGeneratedPoints,
  getDealerPainterGeneratedPointsDetails,
} = require("../../controllers/dealer/dealerSparkClubController");

const router = express.Router();

router.use(authMiddleware, roleMiddleware("DEALER"));
router.get("/registrations", getDealerPainterRegistrations);
router.post(
  "/registrations",
  registrationUpload([
    { name: "aadhaar", maxCount: 1 },
    { name: "panCard", maxCount: 1 },
    { name: "profilePhoto", maxCount: 1 },
    { name: "passbook", maxCount: 1 },
  ]),
  createDealerPainterRegistration
);
router.get("/daily-reports", getDealerSparkClubDailyReports);
router.get("/painters/:painterId/rewards", getDealerPainterRewards);
router.get("/painter-generated-points", getDealerPainterGeneratedPoints);
router.get("/painter-generated-points/:painterId", getDealerPainterGeneratedPointsDetails);

module.exports = router;
