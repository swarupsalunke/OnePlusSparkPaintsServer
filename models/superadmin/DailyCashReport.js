
const mongoose = require("mongoose");

const paymentModes = ["CASH", "UPI", "CARD", "NET_BANKING", "CHEQUE", "OTHER"];
const dailyTransactionTypes = [
  "CASH_SALE",
  "ONLINE_SALE",
  "CREDIT_SALE",
  "CREDIT_RECOVERY",
  "ADVANCE_RECEIVED",
  "CASH_RECEIVED_FROM_COMPANY",
  "BANK_WITHDRAWAL",
  "CASH_EXPENSE",
  "CASH_DEPOSIT",
  "CUSTOMER_REFUND",
  "SUPPLIER_PAYMENT",
  "PAINTER_CASHBACK_PAID",
  "CASH_TRANSFER_TO_COMPANY",
];
const dailyTransactionSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    transactionType: { type: String, required: true, enum: dailyTransactionTypes },
    counterpartyName: { type: String, trim: true, default: "" },
    invoiceNumber: { type: String, trim: true, default: "" },
    amount: { type: Number, required: true, min: 0 },
    paymentMode: {
      type: String,
      enum: [...paymentModes, "CREDIT"],
      required: true,
    },
    bankReferenceNumber: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
    supportingDocument: {
      fileName: { type: String, trim: true, default: "" },
      fileUrl: { type: String, trim: true, default: "" },
      publicId: { type: String, trim: true, default: "" },
    },
    sourceType: { type: String, trim: true, default: "" },
    sourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    approvalStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);
const reportSectionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    status: {
      type: String,
      enum: ["PENDING", "COMPLETE"],
      default: "PENDING",
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const dailyCashReportSchema = new mongoose.Schema(
  {
    // STORE INFORMATION
    reportDate: { type: Date, required: true },
    reportTime: { type: String, required: true },
    shift: { type: String, required: true, trim: true },
    branch: { type: String, required: true, trim: true },
    storeName: { type: String, required: true, trim: true },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      default: null,
    },
    storeManagerEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    storeManagerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    storeManagerName: { type: String, trim: true, default: "" },
    assistantManagerEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    assistantManagerName: { type: String, trim: true, default: "" },
    cashierEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    cashierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    cashierName: { type: String, required: true, trim: true },
    actualClosingTime: { type: String, trim: true, default: "" },
    actualClosingCash: { type: Number, min: 0, default: null },
    closingDifference: { type: Number, default: null },
    cashDifferenceReason: { type: String, trim: true, default: "" },
    netSales: { type: Number, min: 0, default: 0 },
    tallyClosingStockAmount: { type: Number, min: 0, default: null },
    tallyValuationDate: { type: Date, default: null },
    operationsVersion: { type: Number, default: 1 },
    transactions: { type: [dailyTransactionSchema], default: [] },
    sectionData: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    sectionProgress: { type: [reportSectionSchema], default: [] },
    sectionAudit: [
      {
        sectionKey: { type: String, required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        changedAt: { type: Date, default: Date.now },
        previousData: { type: mongoose.Schema.Types.Mixed, default: null },
        nextData: { type: mongoose.Schema.Types.Mixed, default: null },
      },
    ],
    sourceRecords: [
      {
        sectionKey: { type: String, required: true },
        sourceType: { type: String, required: true },
        sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
        reference: { type: String, trim: true, default: "" },
        amount: { type: Number, default: 0 },
        date: { type: Date, default: null },
      },
    ],
    openingPhoto: {
      fileName: { type: String, trim: true },
      fileUrl: { type: String, trim: true },
      publicId: { type: String, trim: true },
    },
    closingPhoto: {
      fileName: { type: String, trim: true },
      fileUrl: { type: String, trim: true },
      publicId: { type: String, trim: true },
    },

    status: {
      type: String,
      enum: ["DRAFT", "SUBMITTED", "VERIFIED", "APPROVED", "REJECTED"],
      default: "DRAFT",
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    submittedAt: { type: Date, default: null },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    verifiedAt: { type: Date, default: null },

    // APPROVAL DETAILS
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    approvedAt: {
      type: Date,
      default: null,
    },

    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: "",
    },

    // OPENING CASH BALANCE
    openingCashBalance: {
      type: Number,
      default: 0,
      min: 0,
    },

    openingBalanceSource: {
      type: String,
      enum: ["MANUAL", "PREVIOUS_CLOSING"],
      default: "MANUAL",
    },
    openingBalanceReason: {
      type: String,
      trim: true,
      default: "",
    },


    // OPENING CASH APPROVAL

    openingBalanceStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED", "NOT_REQUIRED"],
      default: "PENDING",
    },

    openingBalanceApprovedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    openingBalanceApprovedAt: {
      type: Date,
      default: null,
    },

    openingBalanceRejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    openingBalanceRejectedAt: {
      type: Date,
      default: null,
    },

    openingBalanceRejectionReason: {
      type: String,
      trim: true,
      default: "",
    },

    // COLLECTIONS / DIGITAL SETTLEMENT SUMMARY
    collections: {
      cash: { type: Number, default: 0, min: 0 },
      upi: { type: Number, default: 0, min: 0 },
      card: { type: Number, default: 0, min: 0 },
      netBanking: { type: Number, default: 0, min: 0 },
      other: { type: Number, default: 0, min: 0 },
    },

    // INDIVIDUAL RECEIPTS
    receipts: [
      {
        classification: {
          type: String,
          enum: ["TODAYS_SALE", "OLD_RECOVERY", "CUSTOMER_ADVANCE"],
          required: true,
        },
        customerName: { type: String, trim: true },
        receiptNo: { type: String, trim: true },
        referenceNo: { type: String, trim: true },
        invoiceNo: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        paymentMode: {
          type: String,
          enum: paymentModes,
          required: true,
        },
        destinationAccount: { type: String, trim: true },
        remarks: { type: String, trim: true },
      },
    ],

    totalReceipt: { type: Number, default: 0, min: 0 },
    totalCashReceipts: { type: Number, default: 0, min: 0 },
    totalDigitalReceipts: { type: Number, default: 0, min: 0 },

    // CREDIT BILLS - EXISTING FIELD
    creditBills: [
      {
        invoiceNo: { type: String, trim: true },
        customerName: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
      },
    ],

    // EXPENSES
    expenses: [
      {
        expenseHead: { type: String, trim: true },
        payee: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        paymentMode: {
          type: String,
          enum: paymentModes,
          default: "CASH",
        },
        paymentAccount: { type: String, trim: true },
        billAttachment: { type: String, trim: true },
        remarks: { type: String, trim: true },
      },
    ],

    totalExpenses: { type: Number, default: 0, min: 0 },
    totalCashExpenses: { type: Number, default: 0, min: 0 },
    totalDigitalExpenses: { type: Number, default: 0, min: 0 },

    // ADVANCE SALARY
    advanceSalary: [
      {
        employeeId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Employee",
          default: null,
        },
        employeeName: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        paymentMode: {
          type: String,
          enum: paymentModes,
          default: "CASH",
        },
        paymentAccount: { type: String, trim: true },
        reason: { type: String, trim: true },
      },
    ],

    totalAdvanceSalary: { type: Number, default: 0, min: 0 },
    totalDigitalAdvanceSalary: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalCashAdvanceSalary: { type: Number, default: 0, min: 0 },

    // CASH TRANSFERS IN
    cashTransfersIn: [
      {
        from: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        referenceNo: { type: String, trim: true },
        remarks: { type: String, trim: true },
      },
    ],

    totalCashTransfersIn: { type: Number, default: 0, min: 0 },

    // CASH TRANSFERS OUT
    cashTransfersOut: [
      {
        to: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        referenceNo: { type: String, trim: true },
        remarks: { type: String, trim: true },
      },
    ],

    totalCashTransfersOut: { type: Number, default: 0, min: 0 },

    // EXISTING OFFICE TRANSFER FIELD - BACKWARD COMPATIBILITY
    officeTransfer: {
      transferAmount: { type: Number, default: 0, min: 0 },
      transferMode: { type: String, trim: true },
      submittedTo: { type: String, trim: true },
      accountName: { type: String, trim: true },
      referenceNo: { type: String, trim: true },
      remarks: { type: String, trim: true },
    },

    // PURCHASE BILLS
    purchaseBills: [
      {
        vendorName: { type: String, trim: true },
        billNo: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        paymentStatus: {
          type: String,
          enum: ["CASH_PAID", "CREDIT", "PARTIAL"],
          default: "CREDIT",
        },
        paidAmount: { type: Number, default: 0, min: 0 },
        paymentMode: {
          type: String,
          enum: paymentModes,
          default: "CASH",
        },
        attachment: { type: String, trim: true },
      },
    ],

    totalPurchaseAmount: { type: Number, default: 0, min: 0 },
    totalCashPurchasePaid: { type: Number, default: 0, min: 0 },
    totalDigitalPurchasePaid: {
      type: Number,
      default: 0,
      min: 0,
    },

    // SALES RETURNS
    salesReturns: [
      {
        returnNo: { type: String, trim: true },
        invoiceNo: { type: String, trim: true },
        customerName: { type: String, trim: true },
        amount: { type: Number, default: 0, min: 0 },
        refundMode: {
          type: String,
          enum: paymentModes,
          default: "CASH",
        },
        referenceNo: { type: String, trim: true },
        remarks: { type: String, trim: true },
      },
    ],

    totalSalesReturn: { type: Number, default: 0, min: 0 },
    totalCashSalesReturn: { type: Number, default: 0, min: 0 },
    totalDigitalSalesReturn: {
      type: Number,
      default: 0,
      min: 0,
    },

    // CASH CLOSING SUMMARY
    closingBalance: { type: Number, default: 0 },

    // DIGITAL SETTLEMENT SUMMARY
    digitalSettlement: {
      totalDigitalReceipts: { type: Number, default: 0, min: 0 },
      totalDigitalPayments: { type: Number, default: 0, min: 0 },
      netDigitalBalance: { type: Number, default: 0 },
    },

    // DOCUMENTS
    documents: [
      {
        fileName: { type: String, trim: true },
        fileUrl: { type: String, trim: true },
      },
    ],

    remarks: { type: String, trim: true },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model(
  "DailyCashReport",
  dailyCashReportSchema
);
