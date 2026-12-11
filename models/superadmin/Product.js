const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    productName: {
      type: String,
      required: true,
      trim: true,
    },

    sku: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    barcode: {
      type: String,
      trim: true,
    },

    category: {
      type: String,
      required: true,
      trim: true,
    },

    subCategory: {
      type: String,
      trim: true,
    },

    // ======================================================
    // PRODUCT GROUP
    // ======================================================

    group: {
      type: String,
      default: "Others",
      trim: true,
    },

    company: {
      type: String,
      trim: true,
      default: "",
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

    variantFamily: {
      type: String,
      default: "",
      trim: true,
    },

    baseType: {
      type: String,
      enum: ["", "N/A", "White", "First", "Medium", "Yellow", "Dark"],
      default: "",
    },

    mrp: {
      type: Number,
      required: true,
      min: 0,
    },

    discountPrice: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    stockQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    saleEnabled: {
      type: Boolean,
      default: true,
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },
    image: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Product", productSchema);