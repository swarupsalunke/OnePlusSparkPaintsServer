const Order = require("../../models/superadmin/Order");
const Product = require("../../models/superadmin/Product");
const User = require("../../models/superadmin/User");
const Store = require("../../models/superadmin/Store");
const mongoose = require("mongoose");
const { calculateOrderItems } = require("../../utils/orderPricing");
const storeOrderTypes = ["Retail Order", "Shop Order"];

const validOrderProducts = async (items) => {
    const ids = [...new Set(items.map((item) => String(item.product)))];
    if (ids.some((id) => !mongoose.isValidObjectId(id))) return false;
    return await Product.countDocuments({ _id: { $in: ids } }) === ids.length;
};

const validateStoreId = async (storeId) => {
    if (!storeId) return null;
    if (!mongoose.isValidObjectId(storeId)) return false;
    const store = await Store.findOne({ _id: storeId, status: "ACTIVE" }).select("_id");
    return store || false;
};

const getOrderOptions = async (req, res) => {
    try {
          const storeFilter = req.orderActor?.allowedStoreIds
              ? { _id: { $in: req.orderActor.allowedStoreIds }, status: "ACTIVE" }
              : { status: "ACTIVE" };
          const dealerIds = req.orderActor?.allowedStoreIds
              ? await Order.distinct("dealer", { storeId: { $in: req.orderActor.allowedStoreIds } })
              : null;
        const [users, products, stores] = await Promise.all([
              User.find({
                  role: { $in: ["DEALER", "SALES_EXECUTIVE"] },
                  ...(dealerIds ? { _id: { $in: dealerIds } } : {}),
              }).select("name role").lean(),
            Product.find().select("productName sku packingSize baseType variantFamily stockQuantity").lean(),
              Store.find(storeFilter).select("storeName storeCode").sort({ storeName: 1 }).lean(),
        ]);
        return res.json({ success: true, users, products, stores });
    } catch (error) {
        console.error("Fetch order options error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch order options" });
    }
};

const createOrder = async (req, res) => {
    if (req.body.status && !["Draft", "New"].includes(req.body.status)) {
        return res.status(400).json({ success: false, message: "New orders must start as Draft or New" });
    }
    let calculated;
    try {
        calculated = calculateOrderItems(req.body.items);
    } catch (error) {
        return res.status(400).json({ success: false, message: error.message });
    }
    try {
        if (!await validOrderProducts(calculated.items)) {
            return res.status(400).json({ success: false, message: "One or more product SKUs are invalid or no longer available" });
        }
        const {

            orderDate,
            dealer,
            salesExecutive,
            orderType,
            status,
            paymentStatus,
            quotationTerms,
            storeId,
        } = req.body;
        if (req.orderActor?.allowedStoreIds && (
            !storeId || !req.orderActor.allowedStoreIds.includes(String(storeId))
        )) {
            return res.status(403).json({ success: false, message: "Select a store assigned to your account" });
        }
        if (storeOrderTypes.includes(orderType) !== Boolean(storeId)) {
            return res.status(400).json({
                success: false,
                message: storeOrderTypes.includes(orderType)
                    ? "Select a store for retail and shop orders"
                    : "Store assignment is only available for retail and shop orders",
            });
        }
        const validStore = await validateStoreId(storeId);
        if (validStore === false) {
            return res.status(400).json({ success: false, message: "Select an active store or leave the store unassigned" });
        }

        const lastOrder = await Order.findOne({ orderNumber: { $regex: /^ORD-\d+$/ } })
            .sort({ createdAt: -1 });

        let nextNumber = 1;

        if (lastOrder?.orderNumber) {
            const match = lastOrder.orderNumber.match(/\d+$/);

            if (match) {
                nextNumber = Number(match[0]) + 1;
            }
        }

        const orderNumber = `ORD-${String(nextNumber).padStart(3, "0")}`;

        const order = await Order.create({
            orderNumber,
            orderDate,
            dealer,
            salesExecutive,
            orderType,
            ...calculated,
            approval: { state: "Not Requested" },
            status,
            paymentStatus,
            quotationTerms,
            storeId: validStore?._id || null,
        });

        res.status(201).json({
            success: true,
            message: "Order created successfully",
            order,
        });

    } catch (error) {
        console.error("Create order error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to create order",
            error: error.message,
        });
    }
};


// ==========================================
// GET ALL ORDERS
// ==========================================

const getOrders = async (req, res) => {
    try {
        const {
            search,
            status,
            orderType,
            dealer,
            salesExecutive,
            startDate,
            endDate,
        } = req.query;

        const filter = req.orderActor?.allowedStoreIds
            ? { storeId: { $in: req.orderActor.allowedStoreIds } }
            : {};


        // STATUS FILTER
        if (status) {
            filter.status = status;
        }


        // ORDER TYPE FILTER
        if (orderType) {
            filter.orderType = orderType;
        }


        // DEALER FILTER
        if (dealer) {
            filter.dealer = dealer;
        }


        // SALES EXECUTIVE FILTER
        if (salesExecutive) {
            filter.salesExecutive = salesExecutive;
        }


        // DATE FILTER
        if (startDate || endDate) {
            filter.orderDate = {};

            if (startDate) {
                filter.orderDate.$gte = new Date(startDate);
            }

            if (endDate) {
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);

                filter.orderDate.$lte = end;
            }
        }


        let query = Order.find(filter)
            .populate("dealer", "name email phone")
            .populate("salesExecutive", "name email")
            .populate("storeId", "storeName")
            .populate("items.product", "productName sku packingSize baseType mrp discountPrice")
            .populate("approval.approvedBy", "name role")
            .sort({
                orderDate: -1,
                createdAt: -1,
            });


        const orders = await query;


        // SEARCH
        let filteredOrders = orders;

        if (search) {
            const searchText = search.toLowerCase();

            filteredOrders = orders.filter((order) => {

                const orderNumber =
                    order.orderNumber?.toLowerCase() || "";

                const dealerName =
                    order.dealer?.name?.toLowerCase() || "";

                const executiveName =
                    order.salesExecutive?.name?.toLowerCase() || "";

                return (
                    orderNumber.includes(searchText) ||
                    dealerName.includes(searchText) ||
                    executiveName.includes(searchText)
                );
            });
        }


        res.status(200).json({
            success: true,
            count: filteredOrders.length,
            orders: filteredOrders,
            canApprove: req.orderActor?.canApprove === true,
        });

    } catch (error) {
        console.error("Get orders error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch orders",
            error: error.message,
        });
    }
};


// ==========================================
// GET SINGLE ORDER
// ==========================================

const getOrderById = async (req, res) => {
    try {
        const order = await Order.findOne({
            _id: req.params.id,
            ...(req.orderActor?.allowedStoreIds ? { storeId: { $in: req.orderActor.allowedStoreIds } } : {}),
        })
            .populate("dealer", "name email phone")
            .populate("salesExecutive", "name email")
            .populate("storeId", "storeName")
            .populate("items.product", "productName sku packingSize baseType mrp discountPrice")
            .populate("approval.approvedBy", "name role");

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found",
            });
        }

        res.status(200).json({
            success: true,
            order,
        });

    } catch (error) {
        console.error("Get order by ID error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch order",
            error: error.message,
        });
    }
};


// ==========================================
// UPDATE ORDER
// ==========================================

const updateOrder = async (req, res) => {
    const allowedFields = ["dealer", "salesExecutive", "orderType", "items", "totalAmount", "status", "paymentStatus", "quotationTerms", "storeId"];
    if (Object.keys(req.body).some((key) => !allowedFields.includes(key))) {
        return res.status(400).json({ success: false, message: "Unsupported order field" });
    }
    let update = Object.fromEntries(Object.entries(req.body).filter(([key]) => key !== "status"));
    if (Object.prototype.hasOwnProperty.call(update, "storeId")) {
        if (req.orderActor?.allowedStoreIds && !req.orderActor.allowedStoreIds.includes(String(update.storeId || ""))) {
            return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
        }
        const validStore = await validateStoreId(update.storeId);
        if (validStore === false) {
            return res.status(400).json({ success: false, message: "Select an active store or leave the store unassigned" });
        }
        update.storeId = validStore?._id || null;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "items")) {
        try {
            update = { ...update, ...calculateOrderItems(req.body.items) };
        } catch (error) {
            return res.status(400).json({ success: false, message: error.message });
        }
    } else if (Object.prototype.hasOwnProperty.call(req.body, "totalAmount")) {
        return res.status(400).json({ success: false, message: "Order items are required to update the amount" });
    }
    try {
        const existing = await Order.findOne({
            _id: req.params.id,
            ...(req.orderActor?.allowedStoreIds ? { storeId: { $in: req.orderActor.allowedStoreIds } } : {}),
        }).lean();
        if (!existing) return res.status(404).json({ success: false, message: "Order not found" });
        if (req.body.status && req.body.status !== existing.status) {
            return res.status(400).json({ success: false, message: "Change status using the order status action" });
        }
        const nextOrderType = update.orderType || existing.orderType;
        const nextStoreId = Object.prototype.hasOwnProperty.call(update, "storeId")
            ? update.storeId
            : existing.storeId;
        if (req.orderActor?.allowedStoreIds && !storeOrderTypes.includes(nextOrderType)) {
            return res.status(403).json({ success: false, message: "Store users can only manage retail and shop orders" });
        }
        if (storeOrderTypes.includes(nextOrderType) && !nextStoreId) {
            return res.status(400).json({ success: false, message: "Select a store for retail and shop orders" });
        }
        if (req.orderActor?.allowedStoreIds && (
            !nextStoreId || !req.orderActor.allowedStoreIds.includes(String(nextStoreId))
        )) {
            return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
        }
        if (!storeOrderTypes.includes(nextOrderType) && nextStoreId) {
            update.storeId = null;
        }
        const normalizeItems = (items) => items.map((item) => ({
            product: String(item.product), quantity: Number(item.quantity), price: item.price == null ? null : Number(item.price),
        }));
        const terms = (value) => ({
            paymentTerms: value?.paymentTerms || "", deliveryTerms: value?.deliveryTerms || "",
            validityDays: Number(value?.validityDays || 0), notes: value?.notes || "",
        });
        const changed = ["dealer", "salesExecutive", "orderType", "storeId"].some((key) =>
            Object.prototype.hasOwnProperty.call(update, key) && String(update[key] || "") !== String(existing[key] || "")
        ) || (update.items && JSON.stringify(normalizeItems(update.items)) !== JSON.stringify(normalizeItems(existing.items))) ||
            (update.quotationTerms && JSON.stringify(terms(update.quotationTerms)) !== JSON.stringify(terms(existing.quotationTerms)));
        if (changed && ["Dispatched", "Delivered", "Cancelled"].includes(existing.status)) {
            return res.status(409).json({ success: false, message: "Dispatched, delivered or cancelled orders cannot be edited" });
        }
        if (update.items && !await validOrderProducts(update.items)) {
            return res.status(400).json({ success: false, message: "One or more product SKUs are invalid or no longer available" });
        }
        if (changed) {
            update.approval = { state: "Not Requested" };
            if (["Approved", "Processing"].includes(existing.status)) update.status = "New";
        }
        const order = await Order.findOneAndUpdate(
            { _id: existing._id, __v: existing.__v === undefined ? { $exists: false } : existing.__v },
            { $set: update, $inc: { __v: 1 } },
            {
                returnDocument: "after",
                runValidators: true,
            }
        );

        if (!order) {
            return res.status(409).json({
                success: false,
                message: "Order changed; refresh and try again",
            });
        }

        res.status(200).json({
            success: true,
            message: changed && (existing.approval?.state === "Pending" || existing.approval?.state === "Approved" || ["Approved", "Processing"].includes(existing.status))
                ? "Order updated. Approval must be requested again before confirmation."
                : "Order updated successfully",
            order,
        });

    } catch (error) {
        console.error("Update order error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update order",
            error: error.message,
        });
    }
};


// ==========================================
// UPDATE ORDER STATUS
// ==========================================

const updateOrderStatus = async (req, res) => {
    try {
        const { status } = req.body;

        const transitions = {
            Draft: ["New", "Cancelled"],
            New: ["Cancelled"],
            Approved: ["Processing", "Cancelled"],
            Processing: ["Dispatched", "Cancelled"],
            Dispatched: ["Delivered"],
            Delivered: [],
            Cancelled: [],
        };
        if (!Object.prototype.hasOwnProperty.call(transitions, status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order status",
            });
        }

        const existing = await Order.findOne({
            _id: req.params.id,
            ...(req.orderActor?.allowedStoreIds ? { storeId: { $in: req.orderActor.allowedStoreIds } } : {}),
        }).lean();
        if (!existing) return res.status(404).json({ success: false, message: "Order not found" });
        if (existing.status === status) return res.json({ success: true, order: existing });
        if (!transitions[existing.status]?.includes(status)) {
            return res.status(409).json({ success: false, message: "This status change is not allowed; use the approval and confirmation actions" });
        }
        const order = await Order.findOneAndUpdate(
            { _id: existing._id, status: existing.status, __v: existing.__v === undefined ? { $exists: false } : existing.__v },
            { $set: { status }, $inc: { __v: 1 } },
            {
                returnDocument: "after",
                runValidators: true,
            }
        );

        if (!order) {
            return res.status(409).json({
                success: false,
                message: "Order changed; refresh and try again",
            });
        }

        res.status(200).json({
            success: true,
            message: "Order status updated successfully",
            order,
        });

    } catch (error) {
        console.error("Update order status error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update order status",
            error: error.message,
        });
    }
};


// ==========================================
// DELETE ORDER
// ==========================================

const deleteOrder = async (req, res) => {
    try {
        const order = await Order.findOneAndDelete({
            _id: req.params.id,
            ...(req.orderActor?.allowedStoreIds ? { storeId: { $in: req.orderActor.allowedStoreIds } } : {}),
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found",
            });
        }

        res.status(200).json({
            success: true,
            message: "Order deleted successfully",
        });

    } catch (error) {
        console.error("Delete order error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to delete order",
            error: error.message,
        });
    }
};

module.exports = {
    createOrder,
    getOrders,
    getOrderById,
    updateOrder,
    updateOrderStatus,
    deleteOrder,
    getOrderOptions,
};