const mongoose = require("mongoose");

module.exports = new mongoose.Schema({
  state: { type: String, enum: ["Not Requested", "Pending", "Approved"], required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  requestedAt: { type: Date, default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  approvedAt: { type: Date, default: null },
}, { _id: false });
