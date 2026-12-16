const express = require("express");

const router = express.Router();

const {
  createIncome,
  createExpense,
  createInvoice,
  reserveInvoiceId,
  getFinanceTransactions,
  getFinanceDashboard,
  updateFinanceTransaction,
  deleteFinanceTransaction,
} = require("../../controllers/superadmin/financeController");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  loadStoreAccessUser,
  requireFinancialStoreAccess,
} = require("../../middleware/storeAccessMiddleware");

const financeReaders = roleMiddleware(
  "SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT", "STORE_OWNER", "STORE_MANAGER", "MANAGER"
);
const financeWriters = roleMiddleware(
  "SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT", "STORE_OWNER"
);
const financeAdmins = roleMiddleware("SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT");

router.use(authMiddleware, loadStoreAccessUser);
router.get("/dashboard", financeReaders, requireFinancialStoreAccess, getFinanceDashboard);

// Transactions
router.get("/transactions", financeReaders, requireFinancialStoreAccess, getFinanceTransactions);

// Income
router.post("/income", financeWriters, requireFinancialStoreAccess, createIncome);

// Expense
router.post("/expense", financeWriters, requireFinancialStoreAccess, createExpense);

// Invoice
router.post("/invoice/reserve-id", financeAdmins, reserveInvoiceId);
router.post("/invoice", financeWriters, requireFinancialStoreAccess, createInvoice);

// Update Transaction
router.put("/transactions/:id", financeWriters, requireFinancialStoreAccess, updateFinanceTransaction);

// Delete Transaction
router.delete("/transactions/:id", financeWriters, requireFinancialStoreAccess, deleteFinanceTransaction);

module.exports = router;