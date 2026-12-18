const mongoose = require("mongoose");

const taskHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["PENDING", "COMPLETED"], required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    changedAt: { type: Date, default: Date.now },
    note: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const storeSparkClubTaskSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, default: "", maxlength: 2000 },
    dueDate: { type: Date, default: null },
    status: { type: String, enum: ["PENDING", "COMPLETED"], default: "PENDING" },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    completedAt: { type: Date, default: null },
    completionNote: { type: String, trim: true, default: "", maxlength: 1000 },
    statusHistory: { type: [taskHistorySchema], default: [] },
  },
  { timestamps: true }
);

storeSparkClubTaskSchema.index({ storeId: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model("StoreSparkClubTask", storeSparkClubTaskSchema);
