const mongoose = require("mongoose");

const revisionSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    oldRate: { type: Number, default: null },
    newRate: { type: Number, default: null },
    changePercent: { type: Number, default: null },
    validityFrom: { type: Date, default: null },
    validityTo: { type: Date, default: null },
    maker: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    checker: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reason: { type: String, default: "" },
    remarks: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const priceSchema = new mongoose.Schema(
  {
    listName: { type: String, trim: true, default: "" },
    listCode: { type: String, trim: true, unique: true, sparse: true, index: true },
    company: { type: String, trim: true, default: "" },
    priceType: { type: String, enum: ["DEALER", "PAINTER", "SEASONAL", "PROMOTIONAL"], default: null },
    customerScope: { type: String, enum: ["ALL_ELIGIBLE", "CUSTOMER_GROUP", "SELECTED_CUSTOMERS"], default: "ALL_ELIGIBLE" },
    customerGroup: { type: String, trim: true, default: "" },
    customerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", default: [] }],
    locationScope: { type: String, enum: ["ALL_LOCATIONS", "SELECTED_LOCATIONS"], default: "ALL_LOCATIONS" },
    locations: [{ type: String, trim: true }],
    effectiveFrom: { type: Date, default: null },
    effectiveTo: { type: Date, default: null },
    revisionReason: { type: String, trim: true, default: "" },
    parentListId: { type: mongoose.Schema.Types.ObjectId, ref: "Price", default: null },

    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
    tallyStockItemId: { type: String, trim: true, default: "" },
    baseVariant: { type: String, trim: true, default: "" },

    productName: {
      type: String,
      required: true,
      trim: true,
    },

    sku: {
      type: String,
      required: true,
      trim: true,
    },

    barcode: {
      type: String,
      default: "",
      trim: true,
    },

    category: {
      type: String,
      required: true,
      trim: true,
    },

    brand: {
      type: String,
      required: true,
      trim: true,
    },

    packingSize: {
      type: String,
      required: true,
      trim: true,
    },

    packMrp: { type: Number, default: null, min: 0 },
    listRate: { type: Number, default: null, min: 0 },
    taxBasis: { type: String, enum: ["GST_INCLUSIVE", "GST_EXCLUSIVE"], default: "GST_EXCLUSIVE" },
    discountAmount: { type: Number, default: 0, min: 0 },
    netTaxableRate: { type: Number, default: null, min: 0 },
    gstAmount: { type: Number, default: 0, min: 0 },
    finalPayable: { type: Number, default: null, min: 0 },
    fixedPriceMode: { type: Boolean, default: false },
    costRate: { type: Number, default: null, min: 0 },
    marginAmount: { type: Number, default: null },
    marginPercent: { type: Number, default: null },

    priceListType: {
      type: [
        {
          type: String,
          enum: ["DEALER", "PAINTER", "SEASONAL", "PROMOTIONAL"],
        },
      ],
      required: true,
      validate: {
        validator: (types) => types.length > 0,
        message: "At least one price list type is required",
      },
    },

    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    basePrice: {
      type: Number,
      required: true,
      min: 0,
    },

    gstPercent: {
      type: Number,
      default: 0,
      min: 0,
    },

    discountPercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },

    discountPrice: {
      type: Number,
      required: true,
      min: 0,
    },

    effectiveDate: {
      type: Date,
      required: true,
    },

    approvalStatus: {
      type: String,
      enum: ["DRAFT", "PENDING", "APPROVED", "REJECTED"],
      default: "DRAFT",
      index: true,
    },

    effectiveStatus: {
      type: String,
      enum: ["SCHEDULED", "EFFECTIVE", "EXPIRED", "WITHDRAWN"],
      default: null,
      index: true,
    },

    withdrawnAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    returnReason: { type: String, default: "" },
    revisionHistory: { type: [revisionSchema], default: [] },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    approvedAt: {
      type: Date,
      default: null,
    },

    rejectionReason: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Price", priceSchema);