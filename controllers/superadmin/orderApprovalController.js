const mongoose = require("mongoose");
const Order = require("../../models/superadmin/Order");
const DealerOrder = require("../../models/dealer/DealerOrder");
const SalesOrder = require("../../models/salesExecutive/SalesOrder");

const models = { admin: Order, dealer: DealerOrder, executive: SalesOrder };
const eligible = {
  admin: ["Draft", "New"],
  dealer: ["Submitted", "Under Review"],
  executive: ["Submitted"],
};

const changeApproval = (action) => async (req, res) => {
  const { source, id } = req.params;
  if (!Object.prototype.hasOwnProperty.call(models, source) || !mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid order source or ID" });
  }
  if (action === "approve" && !req.orderActor.canApprove) {
    return res.status(403).json({ success: false, message: "Only SUPER_ADMIN or DIRECTOR can approve orders" });
  }
  try {
    const Model = models[source];
    const order = await Model.findById(id).lean();
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (
      req.orderActor.allowedStoreIds &&
      (source !== "admin" || !req.orderActor.allowedStoreIds.includes(String(order.storeId || "")))
    ) {
      return res.status(403).json({ success: false, message: "You are not assigned to this order's store" });
    }
    if (!eligible[source].includes(order.status)) {
      return res.status(409).json({ success: false, message: "This order is not awaiting confirmation" });
    }
    const state = order.approval?.state || "Not Requested";
    if ((action === "request" && state !== "Not Requested") ||
        (action === "approve" && state !== "Pending") ||
        (action === "confirm" && state !== "Approved")) {
      return res.status(409).json({ success: false, message: "Order approval state changed or the required previous step is missing" });
    }
    const now = new Date();
    let update;
    if (action === "request") {
      update = { approval: { state: "Pending", requestedBy: req.orderActor.id, requestedAt: now } };
    } else if (action === "approve") {
      update = { "approval.state": "Approved", "approval.approvedBy": req.orderActor.id, "approval.approvedAt": now };
    } else {
      update = { status: "Approved" };
    }
    const filter = {
      _id: order._id,
      status: order.status,
      __v: order.__v === undefined ? { $exists: false } : order.__v,
      ...(order.approval ? { "approval.state": state } : { approval: { $exists: false } }),
    };
    const changes = { $set: update, $inc: { __v: 1 } };
    if (action === "confirm" && source !== "admin") {
      changes.$push = { trackingHistory: { status: "Approved", date: now } };
    }
    const updated = await Model.findOneAndUpdate(filter, changes, { returnDocument: "after", runValidators: true });
    if (!updated) return res.status(409).json({ success: false, message: "Order changed; refresh and try again" });
    return res.json({ success: true, message: `Order ${action === "request" ? "approval requested" : action === "approve" ? "approved" : "confirmed"}` });
  } catch (error) {
    console.error("Order approval error:", error);
    return res.status(500).json({ success: false, message: "Failed to update order approval" });
  }
};

module.exports = {
  requestOrderApproval: changeApproval("request"),
  approveOrder: changeApproval("approve"),
  confirmOrder: changeApproval("confirm"),
};
