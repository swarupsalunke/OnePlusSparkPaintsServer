const express = require("express");
const mongoose = require("mongoose");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  getStoreAccessFilter,
  loadStoreAccessUser,
} = require("../../middleware/storeAccessMiddleware");
const FinanceTransaction = require("../../models/superadmin/financeTransactionModel");
const Store = require("../../models/superadmin/Store");
const {
  createRecoveryFollowUp,
  getRecoveryAssigneesList,
  getRecoveryDashboard,
  updateInvoiceCreditPeriod,
} = require("../../controllers/superadmin/recoveryController");

const router = express.Router();
const adminRoles = ["SUPER_ADMIN", "DIRECTOR"];
const allowedRoles = roleMiddleware(
  "SUPER_ADMIN", "DIRECTOR", "STORE_OWNER", "STORE_MANAGER", "MANAGER"
);

const requireRecoveryStoreAccess = async (req, res, next) => {
  try {
    const user = req.storeUser;
    if (adminRoles.includes(user.role)) {
      req.allowedStoreIds = null;
      return next();
    }
    if (
      ["STORE_MANAGER", "MANAGER"].includes(user.role) &&
      !user.permissions?.includes("store:financial:view")
    ) {
      return res.status(403).json({ success: false, message: "Financial data access is not enabled for this account" });
    }

    const stores = await Store.find(getStoreAccessFilter(user)).select("_id").lean();
    req.allowedStoreIds = stores.map((store) => String(store._id));
    if (!req.allowedStoreIds.length) {
      return res.status(403).json({ success: false, message: "No stores are assigned to this account" });
    }

    const requestedStoreId = req.body?.storeId || req.query?.storeId;
    if (requestedStoreId && !req.allowedStoreIds.includes(String(requestedStoreId))) {
      return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
    }
    if (req.params.invoiceId && mongoose.isValidObjectId(req.params.invoiceId)) {
      const invoice = await FinanceTransaction.findOne({
        _id: req.params.invoiceId,
        type: { $in: ["INVOICE", "OUTSTANDING"] },
      }).select("storeId").lean();
      if (!invoice || !req.allowedStoreIds.includes(String(invoice.storeId || ""))) {
        return res.status(403).json({ success: false, message: "You do not have access to this invoice" });
      }
    }
    return next();
  } catch (error) {
    console.error("Check recovery store access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify recovery access" });
  }
};

router.use(authMiddleware, loadStoreAccessUser, allowedRoles, requireRecoveryStoreAccess);
router.get("/dashboard", getRecoveryDashboard);
router.get("/assignees", getRecoveryAssigneesList);
router.post("/customers/:customerId/follow-ups", createRecoveryFollowUp);
router.patch("/invoices/:invoiceId/credit-period", updateInvoiceCreditPeriod);

module.exports = router;
