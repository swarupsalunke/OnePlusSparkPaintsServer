const mongoose = require("mongoose");

const tokenRedemptionSchema = new mongoose.Schema(
  {
    token: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "GeneratedToken",
      required: true,
      unique: true,
    },
    tokenId: { type: String, required: true, index: true },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productName: { type: String, required: true },
    bucketSize: { type: String, required: true, trim: true, maxlength: 80 },
    painter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    painterName: { type: String, required: true },
    painterMobile: { type: String, default: "" },
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    dealerName: { type: String, required: true },
    dealerMobile: { type: String, default: "" },
    painterPoints: { type: Number, required: true, min: 0 },
    dealerPoints: { type: Number, required: true, min: 0 },
    tokenCash: { type: Number, min: 0, default: 0 },
    painterCashback: { type: Number, required: true, min: 0 },
    dealerCashback: { type: Number, required: true, min: 0 },
    scannedAt: { type: Date, required: true, default: Date.now },
    status: { type: String, enum: ["COMPLETED"], default: "COMPLETED" },
  },
  { timestamps: true }
);

tokenRedemptionSchema.index({ scannedAt: -1 });

module.exports = mongoose.model("TokenRedemption", tokenRedemptionSchema);
