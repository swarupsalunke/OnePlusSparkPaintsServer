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
  verifyDailyCashReport,
  rejectDailyCashReport,
  approveOpeningBalance,
  rejectOpeningBalance,
  resubmitOpeningBalance,
  listDailyReportTransactions,
  createDailyReportTransaction,
  updateDailyReportTransaction,
  deleteDailyReportTransaction,
  reviewDailyReportTransaction,
  getDailyCashReportSources,
  saveDailyCashReportSection,
  submitDailyCashReport,
} = require("../../controllers/superadmin/dailyCashReportController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  loadStoreAccessUser,
  requireAssignedReportStore,
  requireDailyReportPermission,
} = require("../../middleware/storeAccessMiddleware");

router.use(authMiddleware, loadStoreAccessUser);

// ==========================================
// CREATE
// ==========================================

router.post(
  "/",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  createDailyCashReport
);

// ==========================================
// GET ALL
// ==========================================

router.get(
  "/options",
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "STORE_MANAGER",
    "STORE_OWNER"
  ),
  requireAssignedReportStore,
  getDailyCashReportOptions
);

router.get(
  "/dashboard",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  getCentralizedOperationsDashboard
);

router.get(
  "/",
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "STORE_MANAGER",
    "STORE_OWNER"
  ),
  requireAssignedReportStore,
  getDailyCashReports
);

router.get(
  "/:id/sources",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  getDailyCashReportSources
);

router.get(
  "/:id/transactions",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  listDailyReportTransactions
);

router.post(
  "/:id/transactions",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  createDailyReportTransaction
);

router.put(
  "/:id/transactions/:transactionId",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  updateDailyReportTransaction
);

router.delete(
  "/:id/transactions/:transactionId",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  deleteDailyReportTransaction
);

router.post(
  "/:id/transactions/:transactionId/review",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  reviewDailyReportTransaction
);

router.put(
  "/:id/sections/:sectionKey",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  saveDailyCashReportSection
);

router.post(
  "/:id/submit",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  submitDailyCashReport
);

router.post(
  "/:id/verify",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  verifyDailyCashReport
);

router.post(
  "/:id/opening-balance/approve",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  approveOpeningBalance
);

router.post(
  "/:id/opening-balance/reject",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  rejectOpeningBalance
);

router.post(
  "/:id/opening-balance/resubmit",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  resubmitOpeningBalance
);

// ==========================================
// GET SINGLE
// ==========================================

router.post(
  "/upload",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireDailyReportPermission("daily-report:create"),
  dailyCashReportUpload.single("file"),
  uploadDailyCashReportFile
);

router.get(
  "/:id",
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "STORE_MANAGER",
    "STORE_OWNER"
  ),
  requireAssignedReportStore,
  getDailyCashReportById
);

// ==========================================
// UPDATE
// ==========================================

router.put(
  "/:id",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "STORE_MANAGER", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:create"),
  updateDailyCashReport
);

// ==========================================
// DELETE
// ==========================================

router.delete(
  "/:id",
  roleMiddleware("SUPER_ADMIN"),
  deleteDailyCashReport
);

router.post(
  "/:id/approve",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  approveDailyCashReport
);

router.post(
  "/:id/reject",
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER"),
  requireAssignedReportStore,
  requireDailyReportPermission("daily-report:approve"),
  rejectDailyCashReport
);

module.exports = router;