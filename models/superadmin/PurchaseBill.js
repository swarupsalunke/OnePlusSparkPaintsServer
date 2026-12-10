const mongoose = require("mongoose");

const purchaseBillSchema = new mongoose.Schema({
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: "PurchaseOrder", required: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "SupplierVendor", required: true },
  billNumber: { type: String, required: true, trim: true, uppercase: true },
  billDate: { type: Date, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  financeTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceTransaction", required: true },
}, { timestamps: true });

purchaseBillSchema.index({ supplier: 1, billNumber: 1 }, { unique: true });
module.exports = mongoose.model("PurchaseBill", purchaseBillSchema);
