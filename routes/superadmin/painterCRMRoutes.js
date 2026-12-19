const express = require("express");
const router = express.Router();
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  loadStoreAccessUser,
  requireDailyReportPermission,
} = require("../../middleware/storeAccessMiddleware");
const registrationUpload = require("../../middleware/registrationUpload");
const { requireApprovedDealer } = require("../../middleware/dealerKycAccessMiddleware");
const {
  getPainterCRM,
  getPainter360Profile,
  getPainterCRMOptions,
  getPainterCRMAssignments,
  createPainterCRMAssignment,
  updatePainterCRMAssignmentStatus,
  updatePainterSource,
  getPainterFollowUps,
  createPainterFollowUp,
  updatePainterFollowUpStatus,
  getStoreSparkClubContext,
  getStorePainterRegistrations,
  createStorePainterRegistration,
  getStorePainterFeedback,
  getStoreSparkClubTasks,
  createStoreSparkClubTask,
  updateStoreSparkClubTaskStatus,
  getStoreSparkClubDailyReports,
  createStoreSparkClubDailyReport,
  CRM_ROLES,
  ADMIN_ROLES,
  SPARK_CLUB_ROLES,
} = require("../../controllers/superadmin/painterCRMController");

router.use(authMiddleware, requireApprovedDealer, loadStoreAccessUser);
router.get("/", roleMiddleware(...CRM_ROLES), getPainterCRM);
router.get("/:painterId/360", roleMiddleware(...CRM_ROLES), getPainter360Profile);
router.get("/sources", roleMiddleware(...ADMIN_ROLES), getPainterCRMOptions);
router.get("/assignments", roleMiddleware(...ADMIN_ROLES), getPainterCRMAssignments);
router.post("/assignments", roleMiddleware(...ADMIN_ROLES), createPainterCRMAssignment);
router.patch("/assignments/:assignmentId/status", roleMiddleware(...CRM_ROLES), updatePainterCRMAssignmentStatus);
router.get("/store-context", roleMiddleware(...SPARK_CLUB_ROLES), getStoreSparkClubContext);
router.get("/registrations", roleMiddleware(...SPARK_CLUB_ROLES), getStorePainterRegistrations);
router.post(
  "/registrations",
  roleMiddleware(...SPARK_CLUB_ROLES),
  registrationUpload([
    { name: "aadhaar", maxCount: 1 },
    { name: "panCard", maxCount: 1 },
    { name: "profilePhoto", maxCount: 1 },
    { name: "passbook", maxCount: 1 },
    { name: "cancelledCheque", maxCount: 1 },
  ]),
  createStorePainterRegistration
);
router.get("/feedback", roleMiddleware(...SPARK_CLUB_ROLES), getStorePainterFeedback);
router.get("/tasks", roleMiddleware(...SPARK_CLUB_ROLES), getStoreSparkClubTasks);
router.post("/tasks", roleMiddleware(...ADMIN_ROLES), createStoreSparkClubTask);
router.patch("/tasks/:taskId/status", roleMiddleware(...SPARK_CLUB_ROLES), updateStoreSparkClubTaskStatus);
router.get("/daily-reports", roleMiddleware(...SPARK_CLUB_ROLES), getStoreSparkClubDailyReports);
router.post(
  "/daily-reports",
  roleMiddleware(...SPARK_CLUB_ROLES),
  requireDailyReportPermission("daily-report:create"),
  createStoreSparkClubDailyReport
);
router.patch("/:painterId/source", roleMiddleware(...ADMIN_ROLES), updatePainterSource);
router.get("/:painterId/follow-ups", roleMiddleware(...CRM_ROLES), getPainterFollowUps);
router.post("/:painterId/follow-ups", roleMiddleware(...CRM_ROLES), createPainterFollowUp);
router.patch(
  "/:painterId/follow-ups/:followUpId/status",
  roleMiddleware(...CRM_ROLES),
  updatePainterFollowUpStatus
);

module.exports = router;
