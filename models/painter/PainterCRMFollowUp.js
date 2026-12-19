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
    actorName: { type: String, trim: true, default: "" },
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
    painterName: { type: String, trim: true, default: "" },
    painterUserId: { type: String, trim: true, default: "" },
    painterMobile: { type: String, trim: true, default: "" },
    channelType: { type: String, trim: true, default: "" },
    channelId: { type: String, trim: true, default: "" },
    channelName: { type: String, trim: true, default: "" },
    purpose: { type: String, trim: true, default: "General Follow-up", maxlength: 120 },
    contactMethod: { type: String, trim: true, default: "OTHER", maxlength: 40 },
    contactStatus: { type: String, trim: true, default: "CONTACTED", maxlength: 40 },
    note: { type: String, required: true, trim: true, maxlength: 2000 },
    response: { type: String, trim: true, default: "", maxlength: 1000 },
    nextAction: { type: String, trim: true, default: "", maxlength: 1000 },
    followUpDate: { type: Date, required: true },
    nextFollowUpDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ["PENDING", "COMPLETED"],
      default: "PENDING",
    },
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PainterCRMAssignment",
      default: undefined,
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
painterCRMFollowUpSchema.index({ assignment: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("PainterCRMFollowUp", painterCRMFollowUpSchema);
