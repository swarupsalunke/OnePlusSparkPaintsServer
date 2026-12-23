const mongoose = require("mongoose");

const tokenPointConfigurationSchema = new mongoose.Schema(
  {
    productKey: { type: String, required: true, trim: true },
    productName: { type: String, required: true, trim: true },
    aliases: { type: [String], default: [] },
    bucketSize: { type: String, required: true, trim: true, maxlength: 80 },
    painterPoints: { type: Number, required: true, min: 0 },
    dealerPoints: { type: Number, required: true, min: 0 },
    totalPoints: { type: Number, required: true, min: 0 },
    painterCashback: { type: Number, required: true, min: 0 },
    dealerCashback: { type: Number, required: true, min: 0 },
    totalCashback: { type: Number, required: true, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

tokenPointConfigurationSchema.index(
  { productKey: 1, bucketSize: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "TokenPointConfiguration",
  tokenPointConfigurationSchema
);
