const express = require("express");

const {
  createOrder,
  getOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
  deleteOrder,
} = require("../../controllers/superadmin/orderController");

const router = express.Router();
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  getExternalSalesOrders,
  updateExternalSalesOrderStatus,
} = require("../../controllers/superadmin/externalSalesOrderController");
const { importOrders } = require("../../controllers/superadmin/orderImportController");


// ==========================================
// ORDER ROUTES
// ==========================================

// Create Order
router.post("/", createOrder);

router.get("/external", authMiddleware, roleMiddleware("SUPER_ADMIN"), getExternalSalesOrders);
router.patch("/external/:source/:id/status", authMiddleware, roleMiddleware("SUPER_ADMIN"), updateExternalSalesOrderStatus);
router.post("/import", authMiddleware, roleMiddleware("SUPER_ADMIN"), importOrders);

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