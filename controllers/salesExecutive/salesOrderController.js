
const mongoose = require("mongoose");
const SalesOrder = require("../../models/salesExecutive/SalesOrder");
const Product = require("../../models/superadmin/Product");
const User = require("../../models/superadmin/User");
const SalesExecutiveLead = require("../../models/salesExecutive/SalesExecutiveLead");
const Collection = require("../../models/salesExecutive/Collection");
const recordUserActivity = require("../../utils/recordUserActivity");

const generateOrderId = () =>
  `SEO-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

const getOrderDealers = async (req, res) => {
  try {
    const dealers = await User.find({ role: "DEALER", status: "ACTIVE" })
      .select("name userId mobile")
      .sort({ name: 1 });
    return res.status(200).json({ success: true, dealers });
  } catch (error) {
    console.error("Fetch order dealers error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch dealers" });
  }
};

// PRODUCT CATALOGUE
const getOrderProducts = async (req, res) => {
  try {
    const { search = "", category = "", group = "", brand = "" } = req.query;
    const filter = { status: "ACTIVE", saleEnabled: { $ne: false } };

    if (category) filter.category = category;
    if (group) filter.group = group;
    if (brand) filter.brand = brand;

    if (search.trim()) {
      const regex = new RegExp(
        search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i"
      );
      filter.$or = [
        { productName: regex },
        { sku: regex },
        { barcode: regex },
        { brand: regex },
      ];
    }

    const products = await Product.find(filter).sort({ productName: 1 });

    res.status(200).json({
      success: true,
      count: products.length,
      products,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch product catalogue",
      error: error.message,
    });
  }
};

// CREATE ORDER
const createSalesOrder = async (req, res) => {
  try {
    const salesExecutiveId = req.user?.userId;
    const {
      dealer,
      lead,
      items,
      remarks = "",
      status = "Submitted",
    } = req.body;

    if (!salesExecutiveId) {
      return res.status(401).json({
        success: false,
        message: "Sales Executive authentication required",
      });
    }

    if (!mongoose.isValidObjectId(dealer)) {
      return res.status(400).json({
        success: false,
        message: "Valid dealer is required",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one product",
      });
    }

    if (!["Draft", "Submitted"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "New order can only be Draft or Submitted",
      });
    }

    const dealerUser = await User.findById(dealer);
    if (!dealerUser) {
      return res.status(404).json({
        success: false,
        message: "Dealer not found",
      });
    }
    if (dealerUser.role !== "DEALER" || dealerUser.status !== "ACTIVE") {
      return res.status(400).json({
        success: false,
        message: "Select an active dealer account",
      });
    }


    if (!mongoose.isValidObjectId(lead)) {
      return res.status(400).json({
        success: false,
        message: "Valid lead is required",
      });
    }

    const selectedLead = await SalesExecutiveLead.findOne({
      _id: lead,
      assignedTo: salesExecutiveId,
    });

    if (!selectedLead) {
      return res.status(404).json({
        success: false,
        message: "Selected lead not found",
      });
    }


    const productIds = items.map((item) => item?.product);
    if (productIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const uniqueIds = [...new Set(productIds.map(String))];
    if (uniqueIds.length !== productIds.length) {
      return res.status(400).json({
        success: false,
        message: "Each product may only appear once in an order",
      });
    }
    const products = await Product.find({
      _id: { $in: uniqueIds },
      status: "ACTIVE",
      saleEnabled: { $ne: false },
    });
    const productMap = new Map(products.map((product) => [String(product._id), product]));

    if (productMap.size !== uniqueIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more products are unavailable",
      });
    }

    let subtotal = 0;
    let totalDiscount = 0;

    const orderItems = [];
    for (const item of items) {
      const product = productMap.get(String(item.product));
      const quantity = Number(item.quantity);
      const discount = Number(item.discount ?? 0);

      if (!Number.isFinite(quantity) || quantity < 1 || !Number.isInteger(quantity)) {
        return res.status(400).json({ success: false, message: `Invalid quantity for ${product.productName}` });
      }

      const price = product.discountPrice > 0 ? product.discountPrice : product.mrp;
      const unitPrice = Number(price);
      if (price == null || price === "" || !Number.isFinite(unitPrice) || unitPrice < 0) {
        return res.status(400).json({ success: false, message: `Invalid price for ${product.productName}` });
      }
      if (item.expectedUnitPrice !== undefined && Number(item.expectedUnitPrice) !== unitPrice) {
        return res.status(409).json({
          success: false,
          message: `Price changed for ${product.productName}. Refresh and review the order.`,
        });
      }

      if (!Number.isFinite(discount) || discount < 0 || discount > unitPrice * quantity) {
        return res.status(400).json({ success: false, message: `Invalid discount for ${product.productName}` });
      }

      if (quantity > Number(product.stockQuantity || 0)) {
        return res.status(400).json({ success: false, message: `Insufficient stock for ${product.productName}` });
      }

      const grossTotal = unitPrice * quantity;
      const lineTotal = grossTotal - discount;

      subtotal += grossTotal;
      totalDiscount += discount;

      orderItems.push({
        product: product._id,
        productName: product.productName,
        sku: product.sku || "",
        quantity,
        unit: String(item.unit || product.packingSize || "Unit"),
        unitPrice,
        discount,
        lineTotal,
      });
    }


    const order = await SalesOrder.create({
      orderId: generateOrderId(),
      dealer,
      lead: selectedLead._id,
      salesExecutive: salesExecutiveId,
      items: orderItems,
      subtotal,
      totalDiscount,
      totalAmount: subtotal - totalDiscount,
      approval: { state: "Not Requested" },
      remarks,
      status,
      trackingHistory: [{ status, date: new Date() }],
    });

    if (order.status === "Submitted") {
      await recordUserActivity({
        userId: salesExecutiveId,
        role: "SALES_EXECUTIVE",
        activityType: "SALES_ORDER_SUBMISSION",
        referenceId: order._id,
        metadata: {
          orderId: order.orderId,
          dealerId: order.dealer,
          totalAmount: order.totalAmount,
        },
      });
    }



    const populatedOrder = await SalesOrder.findById(order._id)
      .populate("dealer", "name email")
      .populate("lead", "customerName contactDetails businessType")
      .populate("salesExecutive", "name email")
      .populate("items.product");


    return res.status(201).json({
      success: true,
      message: "Sales order created successfully",
      order: populatedOrder,
    });

  } catch (error) {
    console.error("Create Sales Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create sales order",
    });
  }

};

// ORDER HISTORY
const getSalesOrders = async (req, res) => {
  try {
    if (!req.user?.userId) {
      return res.status(401).json({ success: false, message: "Sales Executive authentication required" });
    }
    const filter = { salesExecutive: req.user.userId };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.dealer && mongoose.isValidObjectId(req.query.dealer)) {
      filter.dealer = req.query.dealer;
    }

    const orders = await SalesOrder.find(filter)
      .populate("dealer", "name email mobile")
      .populate("lead", "customerName contactDetails businessType")
      .populate("items.product")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch sales orders",
      error: error.message,
    });
  }
};

// ORDER DETAILS
const getSalesOrderById = async (req, res) => {
  try {
    const order = await SalesOrder.findOne({
      _id: req.params.id,
      salesExecutive: req.user?.userId,
    })
      .populate("dealer", "name email")
      .populate("salesExecutive", "name email")
      .populate("items.product");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.status(200).json({ success: true, order });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
      error: error.message,
    });
  }
};

// UPDATE ORDER STATUS
const updateSalesOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = [
      "Draft", "Submitted", "Approved", "Processing",
      "Dispatched", "Delivered", "Cancelled",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status",
      });
    }

    const order = await SalesOrder.findOne({
      _id: req.params.id,
      salesExecutive: req.user?.userId,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Status changes should normally be performed by authorized approvers.
    // Sales Executive may only save Draft or submit a Draft.
    if (
      !(
        (order.status === "Draft" && ["Draft", "Submitted"].includes(status)) ||
        (status === "Cancelled" && ["Submitted"].includes(order.status))
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not allowed to make this status change",
      });
    }
    const wasDraft = order.status === "Draft";
    if (status === "Cancelled" && await Collection.exists({
      salesOrder: order._id,
      status: { $ne: "Rejected" },
    })) {
      return res.status(409).json({
        success: false,
        message: "This order has payment entries and cannot be cancelled. Contact an administrator.",
      });
    }
    if (wasDraft && status === "Submitted") {
      const dealer = await User.findById(order.dealer);
      if (!dealer || dealer.role !== "DEALER" || dealer.status !== "ACTIVE") {
        return res.status(409).json({
          success: false,
          message: "The dealer is no longer active. Create a new order for an active dealer.",
        });
      }

      const productIds = [...new Set(order.items.map((item) => String(item.product)))];
      const products = await Product.find({
        _id: { $in: productIds },
        status: "ACTIVE",
        saleEnabled: { $ne: false },
      });
      const productMap = new Map(products.map((product) => [String(product._id), product]));
      const quantities = new Map();
      for (const item of order.items) {
        const id = String(item.product);
        const product = productMap.get(id);
        const quantity = (quantities.get(id) || 0) + Number(item.quantity);
        quantities.set(id, quantity);
        const price = product && (product.discountPrice > 0 ? product.discountPrice : product.mrp);
        if (!product || !Number.isInteger(quantity) || quantity < 1 ||
            quantity > Number(product.stockQuantity || 0) || price == null || price === "" ||
            !Number.isFinite(Number(price)) || Number(price) !== item.unitPrice) {
          return res.status(409).json({
            success: false,
            message: "A product's price or stock has changed. Create a new order with current details.",
          });
        }
      }
    }
    const updatedOrder = await SalesOrder.findOneAndUpdate(
      { _id: order._id, salesExecutive: req.user.userId, status: order.status, __v: order.__v === undefined ? { $exists: false } : order.__v },
      { $set: { status }, $push: { trackingHistory: { status, date: new Date() } }, $inc: { __v: 1 } },
      { new: true, runValidators: true }
    );
    if (!updatedOrder) {
      return res.status(409).json({
        success: false,
        message: "Order status changed. Refresh and try again.",
      });
    }

    if (wasDraft && status === "Submitted") {
      await recordUserActivity({
        userId: req.user.userId,
        role: "SALES_EXECUTIVE",
        activityType: "SALES_ORDER_SUBMISSION",
        referenceId: updatedOrder._id,
        metadata: {
          orderId: updatedOrder.orderId,
          dealerId: updatedOrder.dealer,
          totalAmount: updatedOrder.totalAmount,
        },
      });
    }

    res.status(200).json({
      success: true,
      message: "Order status updated",
      order: updatedOrder,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update order status",
      error: error.message,
    });
  }
};

module.exports = {
  getOrderDealers,
  getOrderProducts,
  createSalesOrder,
  getSalesOrders,
  getSalesOrderById,
  updateSalesOrderStatus,
};
