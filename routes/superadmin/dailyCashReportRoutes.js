const express = require("express");

const router = express.Router();

const dailyCashReportUpload = require("../../middleware/dailyCashReportUpload");

const {
  uploadDailyCashReportFile,
} = require("../../controllers/superadmin/dailyCashReportUploadController");
const {
  getCentralizedOperationsDashboard,
} = require("../../controllers/superadmin/dailyOperationsDashboardController");

const {
  createDailyCashReport,
  getDailyCashReportOptions,
  getDailyCashReports,
  getDailyCashReportById,
  updateDailyCashReport,
  deleteDailyCashReport,
  approveDailyCashReport,
  rejectDailyCashReport,
  approveOpeningBalance,
  rejectOpeningBalance,
  resubmitOpeningBalance,
  getDailyCashReportSources,
  saveDailyCashReportSection,
  submitDailyCashReport,
} = require("../../controllers/superadmin/dailyCashReportController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

// ==========================================
// CREATE
// ==========================================

router.post(
  "/",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  createDailyCashReport
);

// ==========================================
// GET ALL
// ==========================================

router.get(
  "/options",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT"
  ),
  getDailyCashReportOptions
);

router.get(
  "/dashboard",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  getCentralizedOperationsDashboard
);

router.get(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT"
  ),
  getDailyCashReports
);

router.get(
  "/:id/sources",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT"),
  getDailyCashReportSources
);

router.put(
  "/:id/sections/:sectionKey",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  saveDailyCashReportSection
);

router.post(
  "/:id/submit",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  submitDailyCashReport
);

// ==========================================
// GET SINGLE
// ==========================================

router.post(
  "/upload",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  dailyCashReportUpload.single("file"),
  uploadDailyCashReportFile
);

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT"
  ),
  getDailyCashReportById
);

// ==========================================
// APPROVE REPORT
// ==========================================

router.post(
  "/:id/approve",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  approveDailyCashReport
);

// ==========================================
// REJECT REPORT
// ==========================================

router.post(
  "/:id/reject",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  rejectDailyCashReport
);

// opening balance resubmit
router.put(
  "/:id/opening-balance/resubmit",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  resubmitOpeningBalance
);

// OPENING CASH APPROVAL

router.post(
  "/:id/opening-balance/approve",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  approveOpeningBalance
);

router.post(
  "/:id/opening-balance/reject",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  rejectOpeningBalance
);

// ==========================================
// UPDATE
// ==========================================

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  updateDailyCashReport
);

// ==========================================
// DELETE
// ==========================================

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  deleteDailyCashReport
);

module.exports = router;