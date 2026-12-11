const express = require("express");
const router = express.Router();

const {
  resolveExecutive,
  getMyVisits,
  requireAssignedVisit,
  startVisit,
  updateVisitDetails,
} = require("../../controllers/salesExecutive/salesExecutiveBeatController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const salesVisitUpload = require("../../middleware/salesVisitUpload");
const multer = require("multer");

router.use(authMiddleware, roleMiddleware("SALES_EXECUTIVE"), resolveExecutive);
router.get("/my-visits", getMyVisits);
router.patch("/:id/start", requireAssignedVisit, startVisit);
router.patch("/:id/details", requireAssignedVisit, (req, res, next) => {
  salesVisitUpload.single("visitPhoto")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError || error.message === "Only JPG, JPEG, PNG and WEBP images are allowed") {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error("Visit photo upload error:", error);
    return res.status(500).json({ success: false, message: "Failed to upload visit photo" });
  });
}, updateVisitDetails);

module.exports = router;