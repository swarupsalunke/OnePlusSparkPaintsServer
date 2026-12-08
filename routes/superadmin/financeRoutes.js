const express = require("express");

const router = express.Router();

const {
  createIncome,
  createExpense,
  createInvoice,
  getFinanceTransactions,
  getFinanceDashboard,
  updateFinanceTransaction,
  deleteFinanceTransaction,
} = require("../../controllers/superadmin/financeController");

// Finance Dashboard
router.get("/dashboard", getFinanceDashboard);

// Transactions
router.get("/transactions", getFinanceTransactions);

// Income
router.post("/income", createIncome);

// Expense
router.post("/expense", createExpense);

// Invoice
router.post("/invoice", createInvoice);

// Update Transaction
router.put("/transactions/:id", updateFinanceTransaction);

// Delete Transaction
router.delete("/transactions/:id", deleteFinanceTransaction);

module.exports = router;