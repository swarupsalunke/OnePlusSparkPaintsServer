const FinanceTransaction = require("../../models/superadmin/financeTransactionModel");
const Store = require("../../models/superadmin/Store");
const mongoose = require("mongoose");

const resolveStoreId = async (storeId) => {
  if (!storeId) return null;
  if (!mongoose.isValidObjectId(storeId)) return false;
  const store = await Store.findOne({ _id: storeId, status: "ACTIVE" }).select("_id");
  return store || false;
};

// Generate Transaction ID
const generateTransactionId = async (prefix) => {
  const count = await FinanceTransaction.countDocuments();

  const number = String(count + 1).padStart(4, "0");

  return `${prefix}-${new Date().getFullYear()}-${number}`;
};


// ===============================
// CREATE INCOME
// ===============================
const createIncome = async (req, res) => {
  try {
    const {
      date,
      description,
      category,
      account,
      amount,
      paymentMode,
      invoice,
      vendor,
      assignedTo,
      storeId,
    } = req.body;

    if (!description || !category || !account || !amount) {
      return res.status(400).json({
        success: false,
        message: "Description, category, account and amount are required",
      });
    }
    const validStore = await resolveStoreId(storeId);
    if (validStore === false) return res.status(400).json({ success: false, message: "Select an active store or leave the transaction unassigned" });

    const transactionId = await generateTransactionId("INC");

    const transaction = await FinanceTransaction.create({
      transactionId,
      type: "PAYMENT_RECEIVED",
      date: date || new Date(),
      description,
      category,
      account,
      amount,
      paymentMode: paymentMode || "NA",
      status: "RECEIVED",
      invoice: invoice || "",
      vendor: vendor || "",
      assignedTo: assignedTo || null,
      storeId: validStore?._id || null,
    });

    res.status(201).json({
      success: true,
      message: "Income added successfully",
      transaction,
    });
  } catch (error) {
    console.error("Create income error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to add income",
      error: error.message,
    });
  }
};


// ===============================
// CREATE EXPENSE
// ===============================
const createExpense = async (req, res) => {
  try {
    const {
      date,
      description,
      category,
      account,
      amount,
      paymentMode,
      vendor,
      assignedTo,
      storeId,
    } = req.body;

    if (!description || !category || !account || !amount) {
      return res.status(400).json({
        success: false,
        message: "Description, category, account and amount are required",
      });
    }
    const validStore = await resolveStoreId(storeId);
    if (validStore === false) return res.status(400).json({ success: false, message: "Select an active store or leave the transaction unassigned" });

    const transactionId = await generateTransactionId("EXP");

    const transaction = await FinanceTransaction.create({
      transactionId,
      type: "PENDING_PAYMENT",
      date: date || new Date(),
      description,
      category,
      account,
      amount,
      paymentMode: paymentMode || "NA",
      status: "PENDING",
      vendor: vendor || "",
      assignedTo: assignedTo || null,
      storeId: validStore?._id || null,
    });

    res.status(201).json({
      success: true,
      message: "Expense added successfully",
      transaction,
    });
  } catch (error) {
    console.error("Create expense error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to add expense",
      error: error.message,
    });
  }
};

// ===============================
// CREATE INVOICE
// ===============================
const createInvoice = async (req, res) => {
  try {
    const {
      date,
      description,
      category,
      account,
      amount,
      invoice,
      vendor,
      assignedTo,
      storeId,
    } = req.body;

    if (!description || !category || !account || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Description, category, account and a positive amount are required",
      });
    }
    const validStore = await resolveStoreId(storeId);
    if (validStore === false) return res.status(400).json({ success: false, message: "Select an active store or leave the transaction unassigned" });

    const transaction = await FinanceTransaction.create({
      transactionId: await generateTransactionId("INV"),
      type: "INVOICE",
      date: date || new Date(),
      description,
      category,
      account,
      amount: Number(amount),
      paymentMode: "NA",
      status: "OUTSTANDING",
      invoice: invoice || "",
      vendor: vendor || "",
      assignedTo: assignedTo || null,
      storeId: validStore?._id || null,
    });

    res.status(201).json({
      success: true,
      message: "Invoice created successfully",
      transaction,
    });
  } catch (error) {
    console.error("Create invoice error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create invoice",
      error: error.message,
    });
  }
};


// ===============================
// GET ALL TRANSACTIONS
// ===============================
const getFinanceTransactions = async (req, res) => {
  try {
    const transactions = await FinanceTransaction.find()
      .populate("assignedTo", "name email")
      .populate("storeId", "storeName")
      .sort({ date: -1 });

    res.status(200).json({
      success: true,
      count: transactions.length,
      transactions,
    });
  } catch (error) {
    console.error("Get transactions error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch finance transactions",
      error: error.message,
    });
  }
};


// ===============================
// FINANCE DASHBOARD
// ===============================
const getFinanceDashboard = async (req, res) => {
  try {
    const transactions = await FinanceTransaction.find();

    // Income
    const totalIncome = transactions
      .filter((item) => item.type === "PAYMENT_RECEIVED")
      .reduce((sum, item) => sum + item.amount, 0);

    // Expenses
    const totalExpenses = transactions
      .filter((item) => item.type === "PENDING_PAYMENT")
      .reduce((sum, item) => sum + item.amount, 0);

    // Net Profit
    const netProfit = totalIncome - totalExpenses;

    // Invoice count
    const totalInvoices = transactions.filter(
      (item) => item.type === "INVOICE"
    ).length;

    // Payment received
    const paymentReceived = transactions.filter(
      (item) => item.type === "PAYMENT_RECEIVED"
    ).length;

    // Outstanding
    const outstandingTransactions = transactions.filter(
      (item) =>
        (item.type === "OUTSTANDING" && !["PAID", "RECEIVED"].includes(item.status)) ||
        (item.type === "INVOICE" && item.status === "OUTSTANDING")
    );

    const outstandingReceivables = outstandingTransactions.reduce(
      (sum, item) => sum + item.amount,
      0
    );

    // Pending payments
    const pendingTransactions = transactions.filter(
      (item) =>
        item.type === "PENDING_PAYMENT" &&
        !["PAID", "RECEIVED"].includes(item.status)
    );

    const outstandingPayables = pendingTransactions.reduce(
      (sum, item) => sum + item.amount,
      0
    );

    // Pending payment count
    const pendingPayment = pendingTransactions.length;

    // Credit balance
    const creditTransactions = transactions.filter(
      (item) => item.type === "CREDIT_BALANCE"
    );

    const creditBalance = creditTransactions.reduce(
      (sum, item) => sum + item.amount,
      0
    );

    // Follow-up
    const followUps = transactions.filter(
      (item) => item.type === "FOLLOW_UP"
    );

    // Cash in hand
    const paidExpenses = transactions
      .filter((item) => item.type === "PENDING_PAYMENT" && item.status === "PAID")
      .reduce((sum, item) => sum + item.amount, 0);

    const cashInHand = totalIncome - paidExpenses;

    res.status(200).json({
      success: true,

      dashboard: {
        totalIncome,
        totalExpenses,
        netProfit,

        outstandingReceivables,
        outstandingPayables,

        cashInHand,

        totalInvoices,
        paymentReceived,

        outstandingCount: outstandingTransactions.length,
        pendingPayment,

        creditBalance,

        followUpCount: followUps.length,
      },
    });
  } catch (error) {
    console.error("Finance dashboard error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch finance dashboard",
      error: error.message,
    });
  }
};

// Update Finance Transaction
const updateFinanceTransaction = async (req, res) => {
  try {
    const { id } = req.params;
    const validStore = await resolveStoreId(req.body.storeId);
    if (validStore === false) return res.status(400).json({ success: false, message: "Select an active store or leave the transaction unassigned" });

    const updatedTransaction =
      await FinanceTransaction.findOneAndUpdate(
        { _id: id, purchaseBill: null },
        {
          transactionId: req.body.transactionId,
          type: req.body.type,
          date: req.body.date,
          description: req.body.description,
          category: req.body.category,
          account: req.body.account,
          amount: req.body.amount,
          paymentMode: req.body.paymentMode,
          status: req.body.status,
          invoice: req.body.invoice,
          vendor: req.body.vendor,
          assignedTo: req.body.assignedTo || null,
          storeId: validStore?._id || null,
        },
        {
          returnDocument: "after",
          runValidators: true,
        }
      );

    if (!updatedTransaction) {
      if (await FinanceTransaction.exists({ _id: id, purchaseBill: { $ne: null } })) {
        return res.status(409).json({ success: false, message: "Manage purchase bill payments from Order Management" });
      }
      return res.status(404).json({
        success: false,
        message: "Finance transaction not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Finance transaction updated successfully",
      data: updatedTransaction,
    });
  } catch (error) {
    console.error("Update Finance Transaction Error:", error);

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// Delete Finance Transaction
const deleteFinanceTransaction = async (req, res) => {
  try {
    const { id } = req.params;

    const deletedTransaction =
      await FinanceTransaction.findOneAndDelete({ _id: id, purchaseBill: null });

    if (!deletedTransaction) {
      if (await FinanceTransaction.exists({ _id: id, purchaseBill: { $ne: null } })) {
        return res.status(409).json({ success: false, message: "Purchase bill transactions cannot be deleted here" });
      }
      return res.status(404).json({
        success: false,
        message: "Finance transaction not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Finance transaction deleted successfully",
      data: deletedTransaction,
    });
  } catch (error) {
    console.error("Delete Finance Transaction Error:", error);

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


module.exports = {
  createIncome,
  createExpense,
  createInvoice,
  getFinanceTransactions,
  getFinanceDashboard,
  updateFinanceTransaction,
  deleteFinanceTransaction,
};