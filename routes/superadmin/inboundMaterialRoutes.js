const express = require("express");

const authMiddleware =
  require("../../middleware/authMiddleware");

const {
  createInbound,
  getInbounds,
  getInboundById,
  updateInbound,
  updateInboundStatus,
  updateQualityCheck,
  updateQuantityCheck,
  deleteInbound,
  getInboundStats,
  getInboundOverview,
  getInboundSummary,
  getInboundAlerts,
  getMonthlyInboundStats,
} = require("../../controllers/superadmin/inboundMaterialController");

const router = express.Router();
const InboundMaterial = require("../../models/superadmin/InboundMaterial");

const rejectLinkedChanges = async (req, res, next) => {
  try {
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "purchaseOrder") ||
        Object.prototype.hasOwnProperty.call(req.body || {}, "purchaseOrderItem")) {
      return res.status(400).json({ message: "Purchase order links cannot be changed here" });
    }
    const receipt = await InboundMaterial.findById(req.params.id).select("purchaseOrder");
    if (receipt?.purchaseOrder) {
      return res.status(409).json({ message: "Purchase order receipts cannot be changed here because stock has already been posted" });
    }
    return next();
  } catch (error) {
    console.error("Check linked receipt error:", error);
    return res.status(400).json({ message: "Unable to check receipt" });
  }
};

const rejectLinkedQualityRejection = async (req, res, next) => {
  if (req.body.qualityCheck !== "REJECTED") return next();
  return rejectLinkedChanges(req, res, next);
};
// ======================================================
// DASHBOARD
// ======================================================

router.get(
  "/stats",
  authMiddleware,
  getInboundStats
);

router.get(
  "/overview",
  authMiddleware,
  getInboundOverview
);

router.get(
  "/summary",
  authMiddleware,
  getInboundSummary
);

router.get(
  "/alerts",
  authMiddleware,
  getInboundAlerts
);

router.get(
  "/monthly-stats",
  authMiddleware,
  getMonthlyInboundStats
);

// ======================================================
// CREATE INBOUND / GRN
// ======================================================

router.post(
  "/",
  authMiddleware,
  createInbound
);

// ======================================================
// GET ALL INBOUND / GRNs
// ======================================================

router.get(
  "/",
  authMiddleware,
  getInbounds
);

// ======================================================
// GET SINGLE INBOUND
// ======================================================

router.get(
  "/:id",
  authMiddleware,
  getInboundById
);

// ======================================================
// UPDATE INBOUND
// ======================================================

router.put(
  "/:id",
  authMiddleware,
  rejectLinkedChanges,
  updateInbound
);

// ======================================================
// UPDATE STATUS
// ======================================================

router.patch(
  "/:id/status",
  authMiddleware,
  rejectLinkedChanges,
  updateInboundStatus
);

// ======================================================
// UPDATE QUALITY CHECK
// ======================================================

router.patch(
  "/:id/quality-check",
  authMiddleware,
  rejectLinkedQualityRejection,
  updateQualityCheck
);

// ======================================================
// UPDATE QUANTITY CHECK
// ======================================================

router.patch(
  "/:id/quantity-check",
  authMiddleware,
  updateQuantityCheck
);

// ======================================================
// DELETE INBOUND
// ======================================================

router.delete(
  "/:id",
  authMiddleware,
  rejectLinkedChanges,
  deleteInbound
);

module.exports = router;