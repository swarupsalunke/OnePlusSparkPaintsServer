const express = require("express");

const router = express.Router();
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  loadStoreAccessUser,
  requireFollowUpStoreAccess,
} = require("../../middleware/storeAccessMiddleware");
const followUpRoles = roleMiddleware(
  "SUPER_ADMIN", "DIRECTOR", "STORE_OWNER", "STORE_MANAGER", "MANAGER"
);
router.use(authMiddleware, loadStoreAccessUser);

const {
  createFollowUp,
  getAllFollowUps,
  getFollowUpById,
  updateFollowUp,
  addRemarks,
  scheduleFollowUp,
  assignOwnership,
  closeFollowUp,
  deleteFollowUp,
  getFollowUpStats,
} = require("../../controllers/superadmin/followUpController");

// =====================================================
// FOLLOW-UP STATISTICS
// =====================================================

router.get("/stats", followUpRoles, requireFollowUpStoreAccess, getFollowUpStats);


// =====================================================
// CREATE FOLLOW-UP
// =====================================================

router.post("/", followUpRoles, requireFollowUpStoreAccess, createFollowUp);


// =====================================================
// GET ALL FOLLOW-UPS
// =====================================================

router.get("/", followUpRoles, requireFollowUpStoreAccess, getAllFollowUps);


// =====================================================
// GET SINGLE FOLLOW-UP
// =====================================================

router.get("/:id", followUpRoles, requireFollowUpStoreAccess, getFollowUpById);


// =====================================================
// UPDATE FOLLOW-UP
// =====================================================

router.put("/:id", followUpRoles, requireFollowUpStoreAccess, updateFollowUp);


// delete follow UP

router.delete("/:id", followUpRoles, requireFollowUpStoreAccess, deleteFollowUp);


// =====================================================
// ADD REMARKS
// =====================================================

router.patch("/:id/remarks", followUpRoles, requireFollowUpStoreAccess, addRemarks);


// =====================================================
// SCHEDULE FOLLOW-UP
// =====================================================

router.patch("/:id/schedule", followUpRoles, requireFollowUpStoreAccess, scheduleFollowUp);


// =====================================================
// ASSIGN OWNERSHIP
// =====================================================

router.patch("/:id/assign", followUpRoles, requireFollowUpStoreAccess, assignOwnership);


// =====================================================
// CLOSE FOLLOW-UP
// =====================================================

router.patch("/:id/close", followUpRoles, requireFollowUpStoreAccess, closeFollowUp);


module.exports = router;