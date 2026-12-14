const mongoose = require("mongoose");
const orderApprovalSchema = require("./orderApproval");

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
    },

    price: {
      type: Number,
      default: null,
      min: 0,
    },

    total: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  { _id: false }
);


const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    orderDate: {
      type: Date,
      default: Date.now,
    },

    dealer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    salesExecutive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    orderType: {
      type: String,
      enum: [
        "Dealer Order",
        "Project Order",
        "Retail Order",
        "Shop Order",
      ],
      required: true,
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      default: null,
      index: true,
    },

    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: function (items) {
          return items.length > 0;
        },
        message: "At least one product is required",
      },
    },

    totalAmount: {
      type: Number,
      default: null,
      min: 0,
    },

    approval: { type: orderApprovalSchema, default: undefined },

    status: {
      type: String,
      enum: [
        "Draft",
        "New",
        "Processing",
        "Approved",
        "Dispatched",
        "Delivered",
        "Cancelled",
      ],
      default: "New",
    },

    paymentStatus: {
      type: String,
      enum: [
        "Pending",
        "Partially Paid",
        "Paid",
        "Refunded",
      ],
      default: "Pending",
    },
    quotationTerms: {
      type: {
        paymentTerms: { type: String, default: "", trim: true },
        deliveryTerms: { type: String, default: "", trim: true },
        validityDays: { type: Number, default: 0, min: 0 },
        reviewStatus: {
          type: String,
          enum: ["Draft", "Under Review", "Approved", "Rejected"],
          default: "Draft",
        },
        approvedBy: { type: String, default: "", trim: true },
        approvedAt: { type: Date, default: null },
        notes: { type: String, default: "", trim: true },
      },
      default: () => ({
        paymentTerms: "",
        deliveryTerms: "",
        validityDays: 0,
        reviewStatus: "Draft",
        approvedBy: "",
        approvedAt: null,
        notes: "",
      }),
    },
  },

  {
    timestamps: true,
  }
);


module.exports = mongoose.model(
  "Order",
  orderSchema
);