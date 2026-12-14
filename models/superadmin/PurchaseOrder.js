const mongoose = require("mongoose");

const itemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  quantity: { type: Number, required: true, min: 0.000001 },
  receivedQuantity: { type: Number, default: 0, min: 0 },
  unit: { type: String, required: true, trim: true },
  unitPrice: { type: Number, required: true, min: 0 },
});

const purchaseOrderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  orderDate: { type: Date, required: true, default: Date.now },
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store", default: null, index: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "SupplierVendor", required: true },
  purchaseOwner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  items: {
    type: [itemSchema],
    validate: [(items) => items.length > 0, "At least one item is required"],
  },
  status: { type: String, enum: ["Open", "Cancelled"], default: "Open" },
}, { timestamps: true });

module.exports = mongoose.model("PurchaseOrder", purchaseOrderSchema);
