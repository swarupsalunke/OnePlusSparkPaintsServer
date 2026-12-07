const mongoose = require("mongoose");

const productPointRuleSchema = new mongoose.Schema(
  {
    productKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    productName: {
      type: String,
      required: true,
      trim: true,
    },
    aliases: {
      type: [String],
      default: [],
    },
    points10L: {
      type: Number,
      required: true,
      min: 0,
    },
    points20L: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("ProductPointRule", productPointRuleSchema);
