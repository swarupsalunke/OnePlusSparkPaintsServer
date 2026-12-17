const mongoose = require("mongoose");

const recoveryHistorySchema = new mongoose.Schema(
  {
    followedUpAt: { type: Date, required: true, default: Date.now },
    invoiceNumber: { type: String, trim: true, default: "" },
    mode: { type: String, enum: ["CALL", "WHATSAPP", "VISIT"], required: true },
    status: {
      type: String,
      enum: [
        "PAYMENT_PROMISED",
        "PARTIAL_PAYMENT",
        "FOLLOW_UP_PENDING",
        "NO_RESPONSE",
        "DISPUTED",
      ],
      required: true,
    },
    customerResponse: { type: String, required: true, trim: true, maxlength: 2000 },
    promisedPaymentAmount: { type: Number, min: 0, default: 0 },
    nextFollowUpDate: { type: Date, default: null },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    followedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

const recoveryAccountSchema = new mongoose.Schema(
  {
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store", default: null },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    recoveryStatus: {
      type: String,
      enum: [
        "PAYMENT_PROMISED",
        "PARTIAL_PAYMENT",
        "FOLLOW_UP_PENDING",
        "NO_RESPONSE",
        "DISPUTED",
      ],
      default: "FOLLOW_UP_PENDING",
    },
    lastFollowUpDate: { type: Date, default: null },
    nextFollowUpDate: { type: Date, default: null },
    history: { type: [recoveryHistorySchema], default: [] },
  },
  { timestamps: true }
);

recoveryAccountSchema.index({ customerId: 1, storeId: 1 }, { unique: true });

module.exports = mongoose.model("RecoveryAccount", recoveryAccountSchema);
