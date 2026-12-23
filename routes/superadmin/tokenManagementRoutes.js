const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const controller = require("../../controllers/superadmin/tokenManagementController");

const router = express.Router();
const admin = [authMiddleware, roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT")];

router.get("/catalog", ...admin, controller.getCatalog);
router.get("/summary", ...admin, controller.getTokenSummary);
router.get("/configurations", ...admin, controller.getConfigurations);
router.post("/configurations", ...admin, controller.saveConfiguration);
router.put("/configurations/:id", ...admin, controller.saveConfiguration);
router.patch("/configurations/:id/status", ...admin, controller.setConfigurationStatus);
router.get("/tokens", ...admin, controller.getTokens);
router.post("/tokens", ...admin, controller.generateTokens);
router.put("/tokens/:id", ...admin, controller.updateToken);
router.delete("/tokens/:id", ...admin, controller.deleteToken);
router.get("/transactions", ...admin, controller.getTokenTransactions);

module.exports = router;
