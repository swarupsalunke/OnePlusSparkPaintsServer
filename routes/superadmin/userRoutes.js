const express = require("express");
const multer = require("multer");

const router = express.Router();

const uploadProfile = require("../../middleware/uploadProfile");
const uploadDocument = require("../../middleware/uploadMiddleware");
const {
  getBranches,
  createBranch,
} = require("../../controllers/superadmin/branchController");

const {
  createUser,
  getNextUserId,
  getUsers,
  getUnlinkedStoreStaff,
  getUserById,
  getUserStats,
  updateUser,
  deleteUser,
  submitKyc,
  approveKyc,
  rejectKyc,
  requestKycCorrection,
  exportUsers,
  downloadUserTemplate,
  previewUsersImport,
  confirmUsersImport,
  getUserActivity,
  createUserActivity,
} = require("../../controllers/superadmin/userController");

const uploadImportCsv = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (
      file.mimetype === "text/csv" ||
      file.originalname.toLowerCase().endsWith(".csv")
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only CSV files are allowed"));
    }
  },
});

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const { loadStoreAccessUser } = require("../../middleware/storeAccessMiddleware");

// ==========================================
// CREATE USER
// ==========================================

router.post(
  "/",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  uploadProfile.single("profilePicture"),
  createUser
);

// router.post(
//   "/",
//   authMiddleware,
//   roleMiddleware(
//     "SUPER_ADMIN",
//     "DIRECTOR",
//     "MANAGER"
//   ),
//   uploadProfile.single("profilePicture"),
//   createUser
// );

// ==========================================
// GET ALL USERS
// ==========================================

router.get(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  getUsers
);

router.get(
  "/store-staff",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR"),
  getUnlinkedStoreStaff
);

// ==========================================
// DASHBOARD STATS
// IMPORTANT:
// /stats MUST COME BEFORE /:id
// ==========================================

router.get(
  "/next-user-id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  getNextUserId
);

router.get(
  "/branches",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  getBranches
);

router.post(
  "/branches",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  createBranch
);

router.get(
  "/stats",
  authMiddleware,
  loadStoreAccessUser,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "STORE_MANAGER"
  ),
  getUserStats
);

router.get(
  "/import-template",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  downloadUserTemplate
);

router.get(
  "/export",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  exportUsers
);

router.post(
  "/import-preview",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  uploadImportCsv.single("file"),
  previewUsersImport
);

router.post(
  "/import-confirm",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  confirmUsersImport
);

router.get(
  "/:id/activity",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  getUserActivity
);

router.post(
  "/:id/activity",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  uploadDocument.single("attachment"),
  createUserActivity
);

// ==========================================
// GET SINGLE USER
// ==========================================

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  getUserById
);

// ==========================================
// UPDATE USER
// ==========================================

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  uploadProfile.single("profilePicture"),
  updateUser
);

// ==========================================
// DELETE USER
// ==========================================

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN"
  ),
  deleteUser
);

// ==========================================
// SUBMIT KYC
// ==========================================

router.post(
  "/:id/kyc/submit",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "SALES_EXECUTIVE",
    "DEALER",
    "PAINTER"
  ),
  submitKyc
);

// ==========================================
// APPROVE KYC
// ==========================================

router.put(
  "/:id/kyc/approve",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  approveKyc
);

// ==========================================
// REJECT KYC
// ==========================================

router.put(
  "/:id/kyc/reject",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  rejectKyc
);

// ==========================================
// REQUEST KYC CORRECTION
// ==========================================

router.put(
  "/:id/kyc/correction",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  requestKycCorrection
);

// ==========================================
// EXPORT ROUTER
// ==========================================

module.exports = router;