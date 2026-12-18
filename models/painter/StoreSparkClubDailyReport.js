const mongoose = require("mongoose");

const storeSparkClubDailyReportSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reportDate: { type: Date, required: true, index: true },
    registrationsContacted: { type: Number, min: 0, default: 0 },
    pendingKycContacted: { type: Number, min: 0, default: 0 },
    inactivePaintersContacted: { type: Number, min: 0, default: 0 },
    followUpsCompleted: { type: Number, min: 0, default: 0 },
    feedbackCollected: { type: Number, min: 0, default: 0 },
    tokenIssuesReported: { type: Number, min: 0, default: 0 },
    notes: { type: String, trim: true, default: "", maxlength: 3000 },
    nextDayPlan: { type: String, trim: true, default: "", maxlength: 2000 },
  },
  { timestamps: true }
);

storeSparkClubDailyReportSchema.index({ storeId: 1, reportDate: -1 });

module.exports = mongoose.model(
  "StoreSparkClubDailyReport",
  storeSparkClubDailyReportSchema
);
