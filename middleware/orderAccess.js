const User = require("../models/superadmin/User");
const mongoose = require("mongoose");

module.exports = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.user.userId)) {
      return res.status(403).json({ success: false, message: "An active order management account is required" });
    }
    const user = await User.findById(req.user.userId).select("role permissions status isManuallyInactive");
    if (!user || user.status !== "ACTIVE" || user.isManuallyInactive || user.role !== req.user.role) {
      return res.status(403).json({ success: false, message: "An active order management account is required" });
    }
    const approver = ["SUPER_ADMIN", "DIRECTOR"].includes(user.role);
    const employee = !["DEALER", "PAINTER", "SALES_EXECUTIVE"].includes(user.role);
    if (!approver && !(employee && user.permissions.includes("Order Management"))) {
      return res.status(403).json({ success: false, message: "Order Management permission is required" });
    }
    req.orderActor = { id: user._id, role: user.role, canApprove: approver };
    return next();
  } catch (error) {
    console.error("Order authorization error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify order permissions" });
  }
};
