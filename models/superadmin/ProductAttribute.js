const mongoose = require("mongoose");

const productAttributeSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["category", "subcategory", "company", "group", "packingSize"],
      required: true,
    },
    value: {
      type: String,
      required: true,
      trim: true,
    },
    normalizedValue: {
      type: String,
      required: true,
    },
    parentCategory: {
      type: String,
      trim: true,
      default: "",
    },
    normalizedParentCategory: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

productAttributeSchema.index(
  {
    type: 1,
    normalizedParentCategory: 1,
    normalizedValue: 1,
  },
  { unique: true }
);

module.exports = mongoose.model("ProductAttribute", productAttributeSchema);
