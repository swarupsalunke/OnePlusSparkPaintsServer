const DealerOrder = require("../../models/dealer/DealerOrder");
const SalesOrder = require("../../models/salesExecutive/SalesOrder");
const mongoose = require("mongoose");

const models = { dealer: DealerOrder, executive: SalesOrder };
const allowedStatuses = {
  dealer: ["Submitted", "Under Review", "Approved", "Processing", "Dispatched", "Delivered", "Cancelled"],
  executive: ["Draft", "Submitted", "Approved", "Processing", "Dispatched", "Delivered", "Cancelled"],
};

const getExternalSalesOrders = async (req, res) => {
  try {
    const [dealerOrders, executiveOrders] = await Promise.all([
      DealerOrder.find().populate("dealer", "name email phone").populate("items.product").populate("approval.approvedBy", "name role").lean(),
      SalesOrder.find().populate("dealer", "name email phone").populate("salesExecutive", "name email").populate("items.product").populate("approval.approvedBy", "name role").lean(),
    ]);
    const normalize = (order, source) => ({
      ...order,
      source,
      orderNumber: order.orderId,
      orderDate: order.createdAt,
      orderType: "Dealer Order",
      items: order.items.map((item) => ({
        ...item,
        price: item.price ?? item.unitPrice,
        total: item.total ?? item.lineTotal,
      })),
    });
    res.json({
      success: true,
      orders: [
        ...dealerOrders.map((order) => normalize(order, "dealer")),
        ...executiveOrders.map((order) => normalize(order, "executive")),
      ],
    });
  } catch (error) {
    console.error("Fetch external sales orders error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch dealer and executive orders" });
  }
};

const updateExternalSalesOrderStatus = async (req, res) => {
  const { source, id } = req.params;
  const { status } = req.body;
  if (!Object.prototype.hasOwnProperty.call(models, source) || !allowedStatuses[source].includes(status) || !mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid order source or status" });
  }
  try {
    const order = await models[source].findById(id);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (order.status === status) return res.json({ success: true, order });
    const transitions = {
      Draft: ["Submitted", "Cancelled"],
      Submitted: ["Under Review", "Cancelled"],
      "Under Review": ["Cancelled"],
      Approved: ["Processing", "Cancelled"],
      Processing: ["Dispatched", "Cancelled"],
      Dispatched: ["Delivered"],
      Delivered: [],
      Cancelled: [],
    };
    if (!transitions[order.status]?.includes(status)) {
      return res.status(400).json({ success: false, message: `Cannot change ${order.status} to ${status}` });
    }
    const updated = await models[source].findOneAndUpdate(
      { _id: id, status: order.status, __v: order.__v === undefined ? { $exists: false } : order.__v },
      { $set: { status }, $push: { trackingHistory: { status, date: new Date() } }, $inc: { __v: 1 } },
      { returnDocument: "after", runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: "Order status changed; refresh and try again" });
    return res.json({ success: true, order: updated });
  } catch (error) {
    console.error("Update external sales order status error:", error);
    return res.status(500).json({ success: false, message: "Failed to update order status" });
  }
};

module.exports = { getExternalSalesOrders, updateExternalSalesOrderStatus };
