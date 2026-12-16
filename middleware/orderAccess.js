const User = require("../models/superadmin/User");
const Store = require("../models/superadmin/Store");
const mongoose = require("mongoose");
const { getStoreAccessFilter } = require("./storeAccessMiddleware");

module.exports = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.user.userId)) {
      return res.status(403).json({ success: false, message: "An active order management account is required" });
    }
    const user = await User.findById(req.user.userId).select("role permissions status isManuallyInactive employee");
    if (!user || user.status !== "ACTIVE" || user.isManuallyInactive || user.role !== req.user.role) {
      return res.status(403).json({ success: false, message: "An active order management account is required" });
    }
    const approver = ["SUPER_ADMIN", "DIRECTOR"].includes(user.role);
    const storeScoped = ["STORE_OWNER", "STORE_MANAGER"].includes(user.role);
    const employee = !["DEALER", "PAINTER", "SALES_EXECUTIVE"].includes(user.role);
    if (!approver && !storeScoped && !(employee && user.permissions.includes("Order Management"))) {
      return res.status(403).json({ success: false, message: "Order Management permission is required" });
    }
    const allowedStoreIds = storeScoped
      ? (await Store.find(getStoreAccessFilter(user)).select("_id").lean()).map((store) => String(store._id))
      : null;
    req.orderActor = { id: user._id, role: user.role, canApprove: approver, allowedStoreIds };
    return next();
  } catch (error) {
    console.error("Order authorization error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify order permissions" });
  }
};
