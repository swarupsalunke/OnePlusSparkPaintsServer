const express = require("express");

const {
  createOrder,
  getOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
  deleteOrder,
  getOrderOptions,
} = require("../../controllers/superadmin/orderController");

const router = express.Router();
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const orderAccess = require("../../middleware/orderAccess");
const { requestOrderApproval, approveOrder, confirmOrder } = require("../../controllers/superadmin/orderApprovalController");
const {
  getExternalSalesOrders,
  updateExternalSalesOrderStatus,
} = require("../../controllers/superadmin/externalSalesOrderController");
const { importOrders } = require("../../controllers/superadmin/orderImportController");


// ==========================================
// ORDER ROUTES
// ==========================================

// Create Order
router.use(authMiddleware, orderAccess);

router.post("/", createOrder);
router.get("/options", getOrderOptions);
router.get("/external", roleMiddleware("SUPER_ADMIN", "DIRECTOR"), getExternalSalesOrders);
router.patch("/external/:source/:id/status", roleMiddleware("SUPER_ADMIN", "DIRECTOR"), updateExternalSalesOrderStatus);
router.post("/import", roleMiddleware("SUPER_ADMIN"), importOrders);
router.post("/:source/:id/request-approval", requestOrderApproval);
router.post("/:source/:id/approve", approveOrder);
router.post("/:source/:id/confirm", confirmOrder);

// Get All Orders
router.get("/", getOrders);

// Get Single Order
router.get("/:id", getOrderById);

// Update Order
router.put("/:id", updateOrder);

// Update Order Status
router.patch("/:id/status", updateOrderStatus);

// Delete Order
router.delete("/:id", deleteOrder);


module.exports = router;