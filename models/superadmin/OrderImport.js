const mongoose = require("mongoose");

const orderImportSchema = new mongoose.Schema({
  fingerprint: { type: String, required: true, unique: true },
  count: { type: Number, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

module.exports = mongoose.model("OrderImport", orderImportSchema);
