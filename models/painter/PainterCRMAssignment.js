const mongoose = require("mongoose");

const painterCRMAssignmentSchema = new mongoose.Schema(
  {
    assignmentType: {
      type: String,
      enum: ["PERMANENT_PAINTER", "CHANNEL", "SPECIFIC_TASK"],
      required: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    painterIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    }],
    channelType: {
      type: String,
      enum: ["STORE", "DEALER", "FRANCHISE", ""],
      default: "",
    },
    channelId: { type: String, trim: true, default: "" },
    channelName: { type: String, trim: true, default: "" },
    taskType: { type: String, trim: true, default: "", maxlength: 120 },
    priority: {
      type: String,
      enum: ["NORMAL", "HIGH", "URGENT"],
      default: "NORMAL",
    },
    dueDate: { type: Date, default: null },
    instructions: { type: String, trim: true, default: "", maxlength: 2000 },
    status: {
      type: String,
      enum: ["ACTIVE", "PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"],
      default: "ACTIVE",
      index: true,
    },
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    completedAt: { type: Date, default: null },
    completionNote: { type: String, trim: true, default: "", maxlength: 2000 },
    statusHistory: [{
      status: {
        type: String,
        enum: ["ACTIVE", "PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"],
        required: true,
      },
      changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      changedAt: { type: Date, default: Date.now },
      note: { type: String, trim: true, default: "" },
    }],
  },
  { timestamps: true }
);

painterCRMAssignmentSchema.index({ assignedTo: 1, assignmentType: 1, status: 1 });
painterCRMAssignmentSchema.index({ painterIds: 1, assignmentType: 1, status: 1 });
painterCRMAssignmentSchema.index({ channelType: 1, channelId: 1, status: 1 });

module.exports = mongoose.model("PainterCRMAssignment", painterCRMAssignmentSchema);
