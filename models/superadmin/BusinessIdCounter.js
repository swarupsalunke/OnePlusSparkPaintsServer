const mongoose = require("mongoose");

const businessIdCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  sequence: { type: Number, required: true },
});

module.exports = mongoose.model("BusinessIdCounter", businessIdCounterSchema);
