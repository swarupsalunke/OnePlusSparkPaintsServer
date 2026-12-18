const mongoose = require("mongoose");

const painterCRMFollowUpSchema = new mongoose.Schema(
  {
    painter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: { type: String, required: true },
    sourceType: {
      type: String,
      enum: [
        "COMPANY_ADMIN",
        "STORE",
        "DEALER",
        "FRANCHISE",
        "SALES_EXECUTIVE",
      ],
      required: true,
    },
    note: { type: String, required: true, trim: true, maxlength: 2000 },
    followUpDate: { type: Date, required: true },
    nextFollowUpDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["PENDING", "COMPLETED"],
      default: "PENDING",
    },
    statusHistory: [
      {
        status: { type: String, enum: ["PENDING", "COMPLETED"], required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        changedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

painterCRMFollowUpSchema.index({ painter: 1, createdAt: -1 });

module.exports = mongoose.model("PainterCRMFollowUp", painterCRMFollowUpSchema);
