const mongoose = require("mongoose");

const generatedTokenSchema = new mongoose.Schema(
  {
    tokenId: { type: String, required: true, unique: true, trim: true },
    qrPayload: { type: String, required: true, unique: true, trim: true },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productName: { type: String, required: true, trim: true },
    bucketSize: { type: String, required: true, trim: true, maxlength: 80 },
    painterPoints: { type: Number, required: true, min: 0 },
    dealerPoints: { type: Number, required: true, min: 0 },
    totalPoints: { type: Number, required: true, min: 0 },
    tokenCash: { type: Number, min: 0, default: 0 },
    painterCashback: { type: Number, required: true, min: 0 },
    dealerCashback: { type: Number, required: true, min: 0 },
    totalCashback: { type: Number, required: true, min: 0 },
    expiresAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["Not Used", "Used", "Expired", "Blocked"],
      default: "Not Used",
      index: true,
    },
    scannedAt: { type: Date, default: null },
    painter: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

generatedTokenSchema.index({ createdAt: -1 });
generatedTokenSchema.index({ product: 1, bucketSize: 1, status: 1 });
generatedTokenSchema.index({ expiresAt: 1, status: 1 });

module.exports = mongoose.model("GeneratedToken", generatedTokenSchema);
