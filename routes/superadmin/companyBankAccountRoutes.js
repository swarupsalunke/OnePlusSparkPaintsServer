const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  getCompanyBankAccounts,
  getApprovedCompanyBankAccounts,
  createCompanyBankAccount,
  approveCompanyBankAccount,
  updateCompanyBankAccountStatus,
  getFullCompanyBankAccount,
} = require("../../controllers/superadmin/companyBankAccountController");

const router = express.Router();
const adminOnly = roleMiddleware("SUPER_ADMIN");
const storeManagers = roleMiddleware("SUPER_ADMIN", "DIRECTOR");

router.use(authMiddleware);
router.get("/approved", storeManagers, getApprovedCompanyBankAccounts);
router.get("/", adminOnly, getCompanyBankAccounts);
router.post("/", adminOnly, createCompanyBankAccount);
router.patch("/:id/approve", adminOnly, approveCompanyBankAccount);
router.patch("/:id/status", adminOnly, updateCompanyBankAccountStatus);
router.get("/:id/full", adminOnly, getFullCompanyBankAccount);

module.exports = router;
