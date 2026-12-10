const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const controller = require("../../controllers/superadmin/purchaseOrderController");

const router = express.Router();
router.use(authMiddleware, roleMiddleware("SUPER_ADMIN"));
router.get("/", controller.getPurchaseOrders);
router.post("/", controller.createPurchaseOrder);
router.put("/:id", controller.changePurchaseOrder);
router.patch("/:id/cancel", controller.changePurchaseOrder);
router.post("/:id/receipts", controller.createReceipt);
router.post("/:id/bills", controller.createBill);
router.patch("/:id/bills/:billId/status", controller.updateBillStatus);
module.exports = router;
